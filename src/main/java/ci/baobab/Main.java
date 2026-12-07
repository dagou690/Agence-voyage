package ci.baobab;

import io.javalin.Javalin;
import io.javalin.http.Context;
import io.javalin.http.staticfiles.Location;
import org.mindrot.jbcrypt.BCrypt;
import java.util.*;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.ConcurrentHashMap;

public class Main {
    /** Session ouverte par /api/login ; elle expire apres BV_SESSION_HOURS. */
    record Session(String login, String role, long expiresMs) {}
    public static class LoginReq { public String login; public String password; }
    public static class BookReq { public String seat; public String name; public String phone; public String email; }
    public static class ReservationUpdateReq { public String seat; public String name; public String phone; public String email; }
    public static class ScheduleApplyReq { public Map<String, Map<String, String>> assignmentsByAgency; }

    public static class PilotReq { public Integer pilotId; }
    public static class DayReq { public String day; }

    static final Map<String, Session> sessions = new ConcurrentHashMap<>();
    static long sessionMs = 8 * 3_600_000L;
    /* Essais rates par adresse IP : 5 connexions en 10 min, 20 codes de reservation en 10 min */
    static final Throttle loginTries = new Throttle(5, 10 * 60_000L);
    static final Throttle codeTries = new Throttle(20, 10 * 60_000L);

    public static void main(String[] args) {
        Config cfg = new Config(args);
        Peers.agencyId = cfg.agencyId;
        Peers.urls.addAll(cfg.peers);
        Peers.KEY = cfg.agencyKey;
        sessionMs = cfg.sessionMs;
        Database.credentials(cfg.dbUser, cfg.dbPassword);
        Database.init(cfg.dbUrl != null ? cfg.dbUrl : cfg.dbPath, cfg.demoData, cfg.staffPassword, cfg.pilotPassword);
        System.out.println("Base de donnees : " + Database.describe());
        cfg.warnings();

        // Jetty traite chaque requete dans un thread d'un pool : le serveur est concurrent.
        Javalin app = Javalin.create(config -> config.staticFiles.add("/public", Location.CLASSPATH)).start(cfg.port);

        // ---- Etat de l'agence (sonde de sante Docker) ----
        app.get("/api/health", ctx -> {
            Database.flights();   // verifie que la base repond
            ctx.json(Map.of("status", "ok", "agency", Peers.agencyId, "peers", Peers.urls.size()));
        });

        // ---- Limitation des essais rates (mot de passe, code de reservation) ----
        app.before("/api/login", ctx -> { if (loginTries.blocked(ctx.ip())) tooMany(ctx, loginTries); });
        app.after("/api/login", ctx -> { if (ctx.status().getCode() == 401) loginTries.fail(ctx.ip()); });
        app.before("/api/flights/{id}/reservations/{seat}", ctx -> {
            if (ctx.header("X-Cancel-Code") != null && codeTries.blocked(ctx.ip())) tooMany(ctx, codeTries);
        });
        app.after("/api/flights/{id}/reservations/{seat}", ctx -> {
            if (ctx.header("X-Cancel-Code") != null && ctx.status().getCode() == 404) codeTries.fail(ctx.ip());
        });

        // ---- Public ----
        app.get("/api/flights", ctx -> ctx.json(Database.flights()));
        // Vue globale : places locales + places des autres agences (celles qui repondent).
        app.get("/api/flights/{id}/seats", ctx -> {
            List<String> offline = new ArrayList<>();
            Set<String> all = allTaken(ctx.pathParam("id"), offline);
            Map<String, Object> m = new LinkedHashMap<>();
            m.put("rows", Database.ROWS); m.put("letters", Database.LETTERS); m.put("taken", new ArrayList<>(all));
            m.put("agency", Peers.agencyId); m.put("offline", offline);
            ctx.json(m);
        });
        // Trouver une place libre dans un vol en interrogeant toutes les agences.
        app.get("/api/flights/{id}/free-seat", ctx -> {
            Set<String> all = allTaken(ctx.pathParam("id"), new ArrayList<>());
            for (int n = 1; n <= Database.ROWS; n++)
                for (String l : Database.LETTERS)
                    if (!all.contains(n + l)) { ctx.json(Map.of("seat", n + l)); return; }
            err(ctx, 404, "Ce vol est complet.");
        });

        app.post("/api/flights/{id}/reservations", ctx -> {
            String fid = ctx.pathParam("id");
            BookReq b = ctx.bodyAsClass(BookReq.class);
            if (b == null) { err(ctx, 400, "Requete invalide."); return; }
            if (!Database.flightExists(fid)) { err(ctx, 404, "Vol inconnu."); return; }
            if (!Database.validSeat(b.seat)) { err(ctx, 400, "Place invalide."); return; }
            if (b.name == null || b.name.isBlank() || b.name.length() > 80) { err(ctx, 400, "Nom du passager invalide."); return; }
            try {
                String code = Database.book(fid, b.seat, b.name.trim(), clean(b.phone), clean(b.email));
                Peers.Verdict v = Peers.verify(fid, b.seat, Database.createdMs(fid, b.seat));
                if (v == Peers.Verdict.LOST) {   // une autre agence avait deja cette place
                    Database.cancel(fid, b.seat, null);
                    err(ctx, 409, "Cette place est deja reservee par une autre agence."); return;
                }
                if (v == Peers.Verdict.OK) Database.markVerified(fid, b.seat);
                ctx.status(201).json(Map.of("seat", b.seat, "cancelCode", code, "verified", v == Peers.Verdict.OK));
            } catch (Database.SeatTakenException e) {
                err(ctx, 409, "Cette place vient d'etre prise.");
            }
        });

        app.get("/api/flights/{id}/reservations/{seat}", ctx -> {
            String code = ctx.header("X-Cancel-Code");
            if (code == null || code.isBlank()) { err(ctx, 403, "Droit insuffisant."); return; }
            Map<String, Object> reservation = Database.reservationForOwner(
                    ctx.pathParam("id"), ctx.pathParam("seat"), code);
            if (reservation == null) { err(ctx, 404, "Reservation introuvable ou code incorrect."); return; }
            ctx.json(reservation);
        });

        app.put("/api/flights/{id}/reservations/{seat}", ctx -> {
            String fid = ctx.pathParam("id"), oldSeat = ctx.pathParam("seat");
            String code = ctx.header("X-Cancel-Code");
            if (code == null || code.isBlank()) { err(ctx, 403, "Droit insuffisant."); return; }
            if (!Database.flightExists(fid)) { err(ctx, 404, "Vol inconnu."); return; }
            if (!Database.validSeat(oldSeat)) { err(ctx, 400, "Place invalide."); return; }

            ReservationUpdateReq b = ctx.bodyAsClass(ReservationUpdateReq.class);
            if (b == null) { err(ctx, 400, "Requete invalide."); return; }
            String newSeat = b.seat == null ? oldSeat : b.seat;
            if (!Database.validSeat(newSeat)) { err(ctx, 400, "Nouvelle place invalide."); return; }
            if (b.name != null && (b.name.isBlank() || b.name.length() > 80)) {
                err(ctx, 400, "Nom du passager invalide."); return;
            }
            String name = b.name == null ? null : b.name.trim();
            String phone = b.phone == null ? null : clean(b.phone);
            String email = b.email == null ? null : clean(b.email);
            if (name == null && phone == null && email == null && newSeat.equals(oldSeat)) {
                err(ctx, 400, "Aucune modification indiquee."); return;
            }

            if (newSeat.equals(oldSeat)) {
                if (Database.updateReservation(fid, oldSeat, code, name, phone, email) == 0) {
                    err(ctx, 404, "Reservation introuvable ou code incorrect."); return;
                }
                ctx.json(Map.of("seat", newSeat, "verified", true));
                return;
            }

            try {
                long createdMs = Database.copyReservationForMove(fid, oldSeat, newSeat, code, name, phone, email);
                if (createdMs < 0) { err(ctx, 404, "Reservation introuvable ou code incorrect."); return; }
                Peers.Verdict verdict = Peers.verify(fid, newSeat, createdMs);
                if (verdict == Peers.Verdict.LOST) {
                    Database.cancel(fid, newSeat, code);
                    err(ctx, 409, "Cette place est deja reservee par une autre agence."); return;
                }
                if (verdict == Peers.Verdict.OK) Database.markVerified(fid, newSeat);
                if (Database.cancel(fid, oldSeat, code) == 0) {
                    Database.cancel(fid, newSeat, code);
                    err(ctx, 404, "La reservation a change pendant la modification."); return;
                }
                ctx.json(Map.of("seat", newSeat, "verified", verdict == Peers.Verdict.OK));
            } catch (Database.SeatTakenException e) {
                err(ctx, 409, "Cette place vient d'etre prise.");
            }
        });

        app.delete("/api/flights/{id}/reservations/{seat}", ctx -> {
            Session s = session(ctx);
            boolean staff = s != null && s.role().equals("personnel");
            String code = ctx.header("X-Cancel-Code");
            if (!staff && (code == null || code.isBlank())) { err(ctx, 403, "Droit insuffisant."); return; }
            int n = Database.cancel(ctx.pathParam("id"), ctx.pathParam("seat"), staff ? null : code);
            if (n == 0 && staff && Peers.forwardCancel(ctx.pathParam("id"), ctx.pathParam("seat"))) n = 1;
            if (n == 0) { err(ctx, 404, "Reservation introuvable ou code incorrect."); return; }
            ctx.status(204);
        });

        // ---- Authentification ----
        app.post("/api/login", ctx -> {
            LoginReq b = ctx.bodyAsClass(LoginReq.class);
            String[] u = b == null || b.login == null ? null : Database.user(b.login);
            if (u == null || b.password == null || !BCrypt.checkpw(b.password, u[0])) {
                err(ctx, 401, "Identifiant ou mot de passe incorrect."); return;
            }
            String token = UUID.randomUUID().toString();
            sessions.put(token, new Session(b.login, u[1], System.currentTimeMillis() + sessionMs));
            ctx.json(Map.of("token", token, "role", u[1], "login", b.login, "expiresInSeconds", sessionMs / 1000));
        });
        app.post("/api/logout", ctx -> { String t = bearer(ctx); if (t != null) sessions.remove(t); ctx.status(204); });

        // ---- Acces restreint : personnel (tout) et pilote (nom seulement) ----
        app.get("/api/flights/{id}/seats/{seat}", ctx -> {
            Session s = session(ctx);
            if (s == null) { err(ctx, 401, "Authentification requise."); return; }
            Map<String, Object> p = Database.passenger(ctx.pathParam("id"), ctx.pathParam("seat"));
            if (p == null) p = Peers.findPassenger(ctx.pathParam("id"), ctx.pathParam("seat"));
            if (p == null) { err(ctx, 404, "Place libre."); return; }
            if (!s.role().equals("personnel")) { p.remove("phone"); p.remove("email"); }
            ctx.json(p);
        });

        // ---- Plans de vol des pilotes ----
        app.get("/api/pilots", ctx -> {
            if (!isStaff(ctx)) { err(ctx, 403, "Reserve au personnel."); return; }
            ctx.json(Database.pilots());
        });
        app.get("/api/schedule", ctx -> {
            Session s = session(ctx);
            if (s == null) { err(ctx, 401, "Authentification requise."); return; }
            if (s.role().equals("personnel")) { ctx.json(Database.schedule(null)); return; }
            Integer pid = Database.pilotIdByLogin(s.login());
            ctx.json(pid == null ? List.of() : Database.schedule(pid));
        });
        app.post("/api/schedule/optimize", ctx -> {
            if (!isStaff(ctx)) { err(ctx, 403, "Reserve au personnel."); return; }

            List<ScheduleOptimizer.AgencySnapshot> snapshots = new ArrayList<>();
            ScheduleOptimizer.AgencySnapshot local = Database.schedulingSnapshot(Peers.agencyId);
            snapshots.add(local);
            Map<String, Peers.Resp> remoteSnapshots = Peers.requestAll("GET", "/internal/scheduling/snapshot");
            String failures = peerFailures(remoteSnapshots);
            if (!failures.isEmpty()) {
                err(ctx, 503, "Optimisation annulee : agences injoignables ou incompatibles : " + failures); return;
            }
            for (Map.Entry<String, Peers.Resp> entry : remoteSnapshots.entrySet()) {
                try {
                    snapshots.add(Peers.JSON.treeToValue(entry.getValue().body(), ScheduleOptimizer.AgencySnapshot.class));
                } catch (com.fasterxml.jackson.core.JsonProcessingException e) {
                    err(ctx, 502, "Impossible de lire le planning de l'agence " + entry.getKey() + "."); return;
                }
            }

            ScheduleOptimizer.Result result;
            try { result = ScheduleOptimizer.optimize(snapshots); }
            catch (ScheduleOptimizer.OptimizationException e) { err(ctx, 409, e.getMessage()); return; }

            Map<String, Map<String, String>> previous = scheduleMaps(snapshots);
            ScheduleApplyReq proposal = new ScheduleApplyReq();
            proposal.assignmentsByAgency = result.assignmentsByAgency;
            try { Database.validateSchedule(Peers.agencyId, result.assignmentsByAgency.get(Peers.agencyId)); }
            catch (Database.ConflictException e) { err(ctx, 409, e.getMessage()); return; }

            Map<String, Peers.Resp> validation = Peers.requestAllJson(
                    "POST", "/internal/scheduling/validate", proposal);
            failures = peerFailures(validation);
            if (!failures.isEmpty()) {
                err(ctx, 503, "Optimisation annulee sans modification : validation impossible sur " + failures); return;
            }

            Map<String, Peers.Resp> applied = Peers.requestAllJson(
                    "POST", "/internal/scheduling/apply", proposal);
            failures = peerFailures(applied);
            if (!failures.isEmpty()) {
                ScheduleApplyReq rollback = new ScheduleApplyReq(); rollback.assignmentsByAgency = previous;
                String rollbackFailures = peerFailures(Peers.requestAllJson(
                        "POST", "/internal/scheduling/apply", rollback));
                err(ctx, rollbackFailures.isEmpty() ? 409 : 502,
                        rollbackFailures.isEmpty()
                                ? "Optimisation annulee : une agence a refuse le plan (" + failures + "). Les anciens plans ont ete conserves."
                                : "Echec partiel (" + failures + ") et restauration incomplete (" + rollbackFailures + ").");
                return;
            }

            try {
                Database.applySchedule(Peers.agencyId, result.assignmentsByAgency.get(Peers.agencyId));
            } catch (Database.ConflictException | java.sql.SQLException e) {
                ScheduleApplyReq rollback = new ScheduleApplyReq(); rollback.assignmentsByAgency = previous;
                String rollbackFailures = peerFailures(Peers.requestAllJson(
                        "POST", "/internal/scheduling/apply", rollback));
                err(ctx, rollbackFailures.isEmpty() ? 409 : 502,
                        rollbackFailures.isEmpty()
                                ? "Optimisation annulee : le planning local a change. Les agences ont ete restaurees."
                                : "Echec local (" + e.getMessage() + ") et restauration distante incomplete (" + rollbackFailures + ").");
                return;
            }

            ctx.json(Map.of("assignedFlights", result.assignedFlights, "totalFlights", result.totalFlights,
                    "pilotsUsed", result.pilotsUsed, "agencies", snapshots.size()));
        });
        app.post("/api/flights/{id}/pilot", ctx -> {
            if (!isStaff(ctx)) { err(ctx, 403, "Reserve au personnel."); return; }
            PilotReq b = ctx.bodyAsClass(PilotReq.class);
            if (b == null || b.pilotId == null) { err(ctx, 400, "Pilote manquant."); return; }
            try { Database.assign(ctx.pathParam("id"), b.pilotId); ctx.status(204); }
            catch (Database.ConflictException e) { err(ctx, 409, e.getMessage()); }
        });
        app.delete("/api/flights/{id}/pilot", ctx -> {
            if (!isStaff(ctx)) { err(ctx, 403, "Reserve au personnel."); return; }
            Database.unassign(ctx.pathParam("id")); ctx.status(204);
        });
        app.get("/api/unavailabilities", ctx -> {
            Integer pid = myPilotId(ctx);
            if (pid == null) { err(ctx, 403, "Reserve aux pilotes."); return; }
            ctx.json(Database.unavailabilities(pid));
        });
        app.post("/api/unavailabilities", ctx -> {
            Integer pid = myPilotId(ctx);
            if (pid == null) { err(ctx, 403, "Reserve aux pilotes."); return; }
            DayReq d = ctx.bodyAsClass(DayReq.class);
            if (d == null || d.day == null) { err(ctx, 400, "Jour manquant."); return; }
            try { Database.addUnavailability(pid, d.day); ctx.status(204); }
            catch (Database.ConflictException e) { err(ctx, 409, e.getMessage()); }
        });
        app.delete("/api/unavailabilities/{day}", ctx -> {
            Integer pid = myPilotId(ctx);
            if (pid == null) { err(ctx, 403, "Reserve aux pilotes."); return; }
            Database.removeUnavailability(pid, ctx.pathParam("day")); ctx.status(204);
        });

        // ---- Routes internes (agence <-> agence), protegees par une cle partagee ----
        app.get("/internal/flights/{id}/taken", ctx -> {
            if (!internalOk(ctx)) return;
            ctx.json(Map.of("taken", Database.takenSeats(ctx.pathParam("id"))));
        });
        app.get("/internal/flights/{id}/seats/{seat}/info", ctx -> {
            if (!internalOk(ctx)) return;
            long ms = Database.createdMs(ctx.pathParam("id"), ctx.pathParam("seat"));
            if (ms < 0) { err(ctx, 404, "Libre."); return; }
            ctx.json(Map.of("createdMs", ms, "agency", Peers.agencyId));
        });
        app.get("/internal/flights/{id}/seats/{seat}/passenger", ctx -> {
            if (!internalOk(ctx)) return;
            Map<String, Object> p = Database.passenger(ctx.pathParam("id"), ctx.pathParam("seat"));
            if (p == null) { err(ctx, 404, "Libre."); return; }
            ctx.json(p);
        });
        app.delete("/internal/flights/{id}/reservations/{seat}", ctx -> {
            if (!internalOk(ctx)) return;
            if (Database.cancel(ctx.pathParam("id"), ctx.pathParam("seat"), null) == 0) { err(ctx, 404, "Libre."); return; }
            ctx.status(204);
        });
        app.get("/internal/scheduling/snapshot", ctx -> {
            if (!internalOk(ctx)) return;
            ctx.json(Database.schedulingSnapshot(Peers.agencyId));
        });
        app.post("/internal/scheduling/validate", ctx -> {
            if (!internalOk(ctx)) return;
            try {
                ScheduleApplyReq req = ctx.bodyAsClass(ScheduleApplyReq.class);
                if (req == null || req.assignmentsByAgency == null || !req.assignmentsByAgency.containsKey(Peers.agencyId)
                        || req.assignmentsByAgency.get(Peers.agencyId) == null) {
                    err(ctx, 400, "Plan absent pour cette agence."); return;
                }
                Map<String, String> local = req.assignmentsByAgency.get(Peers.agencyId);
                Database.validateSchedule(Peers.agencyId, local);
                ctx.status(204);
            } catch (Database.ConflictException e) { err(ctx, 409, e.getMessage()); }
        });
        app.post("/internal/scheduling/apply", ctx -> {
            if (!internalOk(ctx)) return;
            try {
                ScheduleApplyReq req = ctx.bodyAsClass(ScheduleApplyReq.class);
                if (req == null || req.assignmentsByAgency == null || !req.assignmentsByAgency.containsKey(Peers.agencyId)
                        || req.assignmentsByAgency.get(Peers.agencyId) == null) {
                    err(ctx, 400, "Plan absent pour cette agence."); return;
                }
                Map<String, String> local = req.assignmentsByAgency.get(Peers.agencyId);
                Database.applySchedule(Peers.agencyId, local);
                ctx.status(204);
            } catch (Database.ConflictException e) { err(ctx, 409, e.getMessage()); }
        });

        // Menage periodique : sessions expirees et compteurs d'essais anciens.
        Thread sweeper = new Thread(() -> {
            while (true) {
                try {
                    Thread.sleep(60_000);
                    long now = System.currentTimeMillis();
                    sessions.values().removeIf(x -> x.expiresMs() < now);
                    loginTries.sweep(); codeTries.sweep();
                } catch (InterruptedException e) { return; }
            }
        });
        sweeper.setDaemon(true); sweeper.start();

        // Reverification periodique des reservations faites quand une agence etait injoignable.
        if (!Peers.urls.isEmpty()) {
            Thread t = new Thread(() -> {
                while (true) {
                    try {
                        Thread.sleep(8000);
                        for (String[] r : Database.unverified()) {
                            Peers.Verdict v = Peers.verify(r[0], r[1], Database.createdMs(r[0], r[1]));
                            if (v == Peers.Verdict.LOST) Database.cancel(r[0], r[1], null);
                            else if (v == Peers.Verdict.OK) Database.markVerified(r[0], r[1]);
                        }
                    } catch (Exception ignored) {}
                }
            });
            t.setDaemon(true); t.start();
        }

        app.exception(Exception.class, (e, ctx) -> {
            // Corps JSON illisible ou mal forme : erreur du client, pas du serveur.
            for (Throwable t = e; t != null; t = t.getCause())
                if (t instanceof com.fasterxml.jackson.core.JsonProcessingException
                        || (t instanceof NullPointerException && String.valueOf(t.getMessage()).startsWith("readValue("))) {
                    err(ctx, 400, "Requete invalide."); return;   // corps vide, "null" ou JSON invalide
                }
            // Le detail reste dans le journal du serveur, il n'est pas renvoye au navigateur.
            e.printStackTrace();
            err(ctx, 500, "Erreur serveur. Reessayez dans un instant.");
        });
        System.out.println("Agence " + cfg.agencyId + " demarree sur http://localhost:" + cfg.port + (cfg.peers.isEmpty() ? "" : " (pairs : " + String.join(", ", cfg.peers) + ")"));
    }

    static void err(Context ctx, int code, String msg) { ctx.status(code).json(Map.of("error", msg)); }
    static String clean(String s) { return s == null ? "" : (s.trim().length() > 80 ? s.trim().substring(0, 80) : s.trim()); }
    static String bearer(Context ctx) {
        String h = ctx.header("Authorization");
        return (h != null && h.startsWith("Bearer ")) ? h.substring(7) : null;
    }
    static Session session(Context ctx) {
        String t = bearer(ctx); if (t == null) return null;
        Session s = sessions.get(t);
        if (s != null && s.expiresMs() < System.currentTimeMillis()) { sessions.remove(t); return null; }
        return s;
    }
    /** Refus temporaire apres trop d'essais rates ; skip() evite d'executer la route. */
    static void tooMany(Context ctx, Throttle t) {
        ctx.header("Retry-After", String.valueOf(t.retryAfter(ctx.ip())));
        err(ctx, 429, "Trop d'essais. Reessayez dans quelques minutes.");
        ctx.skipRemainingHandlers();
    }
    static boolean isStaff(Context ctx) { Session s = session(ctx); return s != null && s.role().equals("personnel"); }
    static Integer myPilotId(Context ctx) throws java.sql.SQLException {
        Session s = session(ctx);
        return (s == null || !s.role().equals("pilote")) ? null : Database.pilotIdByLogin(s.login());
    }
    static boolean internalOk(Context ctx) {
        // comparaison en temps constant : la duree de la reponse ne revele rien de la cle
        String got = ctx.header("X-Agency-Key");
        if (got != null && java.security.MessageDigest.isEqual(
                got.getBytes(java.nio.charset.StandardCharsets.UTF_8), Peers.KEY.getBytes(java.nio.charset.StandardCharsets.UTF_8))) return true;
        err(ctx, 403, "Acces interne refuse."); return false;
    }
    static Set<String> allTaken(String fid, List<String> offline) throws java.sql.SQLException {
        Set<String> all = new LinkedHashSet<>(Database.takenSeats(fid));
        for (Map.Entry<String, Peers.Resp> e : Peers.requestAll("GET", "/internal/flights/" + fid + "/taken").entrySet()) {
            Peers.Resp r = e.getValue();
            if (r.down()) { offline.add(e.getKey()); continue; }
            if (r.ok() && r.body() != null) r.body().path("taken").forEach(n -> all.add(n.asText()));
        }
        return all;
    }

    static Map<String, Map<String, String>> scheduleMaps(List<ScheduleOptimizer.AgencySnapshot> snapshots) {
        Map<String, Map<String, String>> schedules = new LinkedHashMap<>();
        for (ScheduleOptimizer.AgencySnapshot snapshot : snapshots) {
            Map<String, String> local = new LinkedHashMap<>();
            for (ScheduleOptimizer.Assignment assignment : snapshot.assignments)
                local.put(assignment.flightId, assignment.pilotKey);
            schedules.put(snapshot.agency, local);
        }
        return schedules;
    }

    static String peerFailures(Map<String, Peers.Resp> responses) {
        List<String> failures = new ArrayList<>();
        responses.forEach((agency, response) -> {
            if (response.down()) failures.add(agency + " (injoignable)");
            else if (!response.ok()) failures.add(agency + " (HTTP " + response.status() + ")");
        });
        return String.join(", ", failures);
    }
}
