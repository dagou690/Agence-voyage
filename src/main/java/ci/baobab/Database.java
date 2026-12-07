package ci.baobab;

import org.mindrot.jbcrypt.BCrypt;
import java.sql.*;
import java.util.*;

/**
 * Acces a la base via JDBC. Une connexion par operation : simple et sur en concurrence.
 * Deux moteurs : SQLite (un fichier, par defaut) ou PostgreSQL (URL jdbc:postgresql://...).
 * Le SQL est commun ; seules la creation des tables et la detection des doublons different.
 */
public class Database {
    private static String url;
    private static boolean pg;
    private static String dbUser, dbPassword;
    private static boolean demoReservations = true;
    private static String staffPassword = "agence2026", pilotPassword = "cockpit";
    public static final int ROWS = 24;
    public static final String[] LETTERS = {"A", "B", "C", "D", "E", "F"};

    /** Identifiants PostgreSQL (BV_DB_USER / BV_DB_PASSWORD). Inutile pour SQLite. */
    public static void credentials(String user, String password) { dbUser = user; dbPassword = password; }

    /** Nom du moteur et de la base, sans identifiants : pour les messages de demarrage. */
    public static String describe() {
        return pg ? "PostgreSQL " + url.replaceFirst("^jdbc:postgresql://", "").replaceFirst("[?].*$", "")
                  : "SQLite " + url.substring("jdbc:sqlite:".length());
    }

    public static Connection conn() throws SQLException {
        if (pg) return dbUser == null ? DriverManager.getConnection(url) : DriverManager.getConnection(url, dbUser, dbPassword);
        Connection c = DriverManager.getConnection(url);
        try (Statement s = c.createStatement()) {
            s.execute("PRAGMA foreign_keys=ON");
            s.execute("PRAGMA busy_timeout=5000"); // attend si la base est verrouillee par un autre thread
        }
        return c;
    }

    public static void init(String dbFile, boolean demo) { init(dbFile, demo, staffPassword, pilotPassword); }

    /**
     * target : chemin d'un fichier SQLite, ou URL JDBC complete (jdbc:postgresql://hote:5432/base).
     * staffPw / pilotPw : mots de passe des comptes du personnel et des pilotes (BV_STAFF_PASSWORD, BV_PILOT_PASSWORD).
     */
    public static void init(String target, boolean demo, String staffPw, String pilotPw) {
        demoReservations = demo; staffPassword = staffPw; pilotPassword = pilotPw;
        url = target.startsWith("jdbc:") ? target : "jdbc:sqlite:" + target;
        pg = url.startsWith("jdbc:postgresql:");
        String serial = pg ? "SERIAL PRIMARY KEY" : "INTEGER PRIMARY KEY";          // id auto-incremente
        String stamp = pg ? "TIMESTAMP DEFAULT CURRENT_TIMESTAMP" : "TEXT DEFAULT CURRENT_TIMESTAMP";
        try (Connection c = conn(); Statement s = c.createStatement()) {
            s.execute("CREATE TABLE IF NOT EXISTS flights(id TEXT PRIMARY KEY, route TEXT NOT NULL, departure TEXT NOT NULL)");
            s.execute("CREATE TABLE IF NOT EXISTS users(login TEXT PRIMARY KEY, pw_hash TEXT NOT NULL, role TEXT NOT NULL)");
            // La cle primaire (flight_id, seat) interdit physiquement la double reservation d'une place.
            s.execute("CREATE TABLE IF NOT EXISTS reservations(" +
                    "flight_id TEXT NOT NULL REFERENCES flights(id), seat TEXT NOT NULL, " +
                    "passenger_name TEXT NOT NULL, phone TEXT, email TEXT, cancel_code TEXT NOT NULL, created_ms BIGINT NOT NULL DEFAULT 0, verified INTEGER NOT NULL DEFAULT 1, " +
                    "created_at " + stamp + ", PRIMARY KEY(flight_id, seat))");
            s.execute("CREATE TABLE IF NOT EXISTS pilots(id " + serial + ", name TEXT NOT NULL, login TEXT UNIQUE)");
            // Un vol a au plus un pilote, et un pilote ne peut avoir qu'un vol par jour (contrainte UNIQUE).
            s.execute("CREATE TABLE IF NOT EXISTS assignments(flight_id TEXT PRIMARY KEY REFERENCES flights(id), " +
                    "pilot_id INTEGER NOT NULL REFERENCES pilots(id), day TEXT NOT NULL, UNIQUE(pilot_id, day))");
            s.execute("CREATE TABLE IF NOT EXISTS unavailabilities(pilot_id INTEGER NOT NULL REFERENCES pilots(id), " +
                    "day TEXT NOT NULL, PRIMARY KEY(pilot_id, day))");
            seed(c);
            syncPasswords(c);
        } catch (SQLException e) {
            throw new RuntimeException("Initialisation de la base impossible (" + describe() + ") : " + e.getMessage(), e);
        }
    }

    private static void seed(Connection c) throws SQLException {
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT COUNT(*) FROM flights")) {
            if (r.next() && r.getInt(1) > 0) return;
        }
        String[][] flights = {
                {"BV101", "Abidjan - Paris", "2026-12-12 08:40", "0.62"},
                {"BV205", "Abidjan - Dakar", "2026-12-13 14:15", "0.35"},
                {"BV317", "Abidjan - Casablanca", "2026-12-15 22:05", "0.88"}};
        String[] names = {"Kouassi Yao", "Traore Aicha", "N'Guessan Marc", "Diallo Fatou", "Kone Ibrahim",
                "Bamba Salimata", "Yapi Eric", "Coulibaly Awa", "Ouattara Sekou", "Aka Josiane"};
        Random rnd = new Random(42);
        try (PreparedStatement pf = c.prepareStatement("INSERT INTO flights VALUES(?,?,?)");
             PreparedStatement pr = c.prepareStatement(
                     "INSERT INTO reservations(flight_id,seat,passenger_name,phone,email,cancel_code) VALUES(?,?,?,?,?,?)")) {
            for (String[] f : flights) {
                pf.setString(1, f[0]); pf.setString(2, f[1]); pf.setString(3, f[2]); pf.executeUpdate();
                double fill = demoReservations ? Double.parseDouble(f[3]) : 0;
                for (int n = 1; n <= ROWS; n++)
                    for (String l : LETTERS)
                        if (rnd.nextDouble() < fill) {
                            String nm = names[rnd.nextInt(names.length)];
                            pr.setString(1, f[0]); pr.setString(2, n + l); pr.setString(3, nm);
                            pr.setString(4, "+225 07 " + (10000000 + rnd.nextInt(89999999)));
                            pr.setString(5, nm.split(" ")[0].toLowerCase().replace("'", "") + "@mail.ci");
                            pr.setString(6, newCode());
                            pr.executeUpdate();
                        }
            }
        }
        try (PreparedStatement pu = c.prepareStatement("INSERT INTO users VALUES(?,?,?)")) {
            pu.setString(1, "agent");  pu.setString(2, BCrypt.hashpw(staffPassword, BCrypt.gensalt())); pu.setString(3, "personnel"); pu.executeUpdate();
            pu.setString(1, "pilote"); pu.setString(2, BCrypt.hashpw(pilotPassword, BCrypt.gensalt()));    pu.setString(3, "pilote");    pu.executeUpdate();
        }
        String[][] pil = {{"Cdt Konan Brou", "pilote"}, {"Cdt Mariam Sylla", "pilote2"}, {"Cdt Herve Gnahore", "pilote3"}};
        try (PreparedStatement pp = c.prepareStatement("INSERT INTO pilots(name, login) VALUES(?,?)");
             PreparedStatement pu2 = c.prepareStatement("INSERT INTO users VALUES(?,?,?) ON CONFLICT DO NOTHING")) {
            for (String[] p : pil) {
                pp.setString(1, p[0]); pp.setString(2, p[1]); pp.executeUpdate();
                pu2.setString(1, p[1]); pu2.setString(2, BCrypt.hashpw(pilotPassword, BCrypt.gensalt())); pu2.setString(3, "pilote"); pu2.executeUpdate();
            }
        }
        System.out.println("Base initialisee avec des donnees de demonstration.");
    }

    /** Les mots de passe configures font foi : une base deja creee est mise a jour au demarrage. */
    private static void syncPasswords(Connection c) throws SQLException {
        List<String[]> change = new ArrayList<>();
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT login, pw_hash, role FROM users")) {
            while (r.next()) {
                String want = r.getString(3).equals("personnel") ? staffPassword : pilotPassword;
                if (!BCrypt.checkpw(want, r.getString(2))) change.add(new String[]{r.getString(1), BCrypt.hashpw(want, BCrypt.gensalt())});
            }
        }
        try (PreparedStatement p = c.prepareStatement("UPDATE users SET pw_hash=? WHERE login=?")) {
            for (String[] u : change) { p.setString(1, u[1]); p.setString(2, u[0]); p.executeUpdate(); }
        }
        if (!change.isEmpty()) System.out.println("Mots de passe mis a jour pour " + change.size() + " compte(s).");
    }

    public static List<Map<String, Object>> flights() throws SQLException {
        List<Map<String, Object>> out = new ArrayList<>();
        try (Connection c = conn(); Statement s = c.createStatement();
             ResultSet r = s.executeQuery("SELECT id, route, departure FROM flights ORDER BY departure")) {
            while (r.next()) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("id", r.getString(1)); m.put("route", r.getString(2)); m.put("departure", r.getString(3));
                out.add(m);
            }
        }
        return out;
    }

    /** Liste publique des places occupees : aucune donnee personnelle ici. */
    public static Map<String, Object> seats(String flightId) throws SQLException {
        List<String> taken = new ArrayList<>();
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT seat FROM reservations WHERE flight_id=?")) {
            p.setString(1, flightId);
            try (ResultSet r = p.executeQuery()) { while (r.next()) taken.add(r.getString(1)); }
        }
        Map<String, Object> m = new LinkedHashMap<>();
        m.put("rows", ROWS); m.put("letters", LETTERS); m.put("taken", taken);
        return m;
    }

    public static class SeatTakenException extends Exception {}

    /** Violation d'une cle primaire ou d'une contrainte UNIQUE (code SQL standard 23505 sous PostgreSQL). */
    static boolean duplicate(SQLException e) {
        if ("23505".equals(e.getSQLState())) return true;
        String m = String.valueOf(e.getMessage());
        return m.contains("PRIMARYKEY") || m.contains("UNIQUE");
    }

    static String newCode() { return UUID.randomUUID().toString().substring(0, 8); }

    public static boolean validSeat(String s) {
        if (s == null || !s.matches("\\d{1,2}[A-F]")) return false;
        int n = Integer.parseInt(s.substring(0, s.length() - 1));
        return n >= 1 && n <= ROWS;
    }

    public static boolean flightExists(String id) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT 1 FROM flights WHERE id=?")) {
            p.setString(1, id);
            try (ResultSet r = p.executeQuery()) { return r.next(); }
        }
    }

    /** Reserve une place. La cle primaire (flight_id, seat) garantit qu'un seul des appels simultanes reussit. */
    public static String book(String flightId, String seat, String name, String phone, String email)
            throws SQLException, SeatTakenException {
        String code = newCode();
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement(
                "INSERT INTO reservations(flight_id,seat,passenger_name,phone,email,cancel_code,created_ms,verified) VALUES(?,?,?,?,?,?,?,0)")) {
            p.setString(1, flightId); p.setString(2, seat); p.setString(3, name);
            p.setString(4, phone); p.setString(5, email); p.setString(6, code); p.setLong(7, System.currentTimeMillis());
            p.executeUpdate();
            return code;
        } catch (SQLException e) {
            if (duplicate(e)) throw new SeatTakenException();
            throw e;
        }
    }

    /** codeOrNull == null : annulation par le personnel. Sinon le code d'annulation doit correspondre. */
    public static int cancel(String flightId, String seat, String codeOrNull) throws SQLException {
        String sql = "DELETE FROM reservations WHERE flight_id=? AND seat=?" + (codeOrNull == null ? "" : " AND cancel_code=?");
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement(sql)) {
            p.setString(1, flightId); p.setString(2, seat);
            if (codeOrNull != null) p.setString(3, codeOrNull);
            return p.executeUpdate();
        }
    }

    public static Map<String, Object> reservationForOwner(String flightId, String seat, String code) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement(
                "SELECT passenger_name, phone, email FROM reservations WHERE flight_id=? AND seat=? AND cancel_code=?")) {
            p.setString(1, flightId); p.setString(2, seat); p.setString(3, code);
            try (ResultSet r = p.executeQuery()) {
                if (!r.next()) return null;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("seat", seat); m.put("name", r.getString(1)); m.put("phone", r.getString(2)); m.put("email", r.getString(3));
                return m;
            }
        }
    }

    public static int updateReservation(String flightId, String seat, String code, String name, String phone, String email)
            throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement(
                "UPDATE reservations SET passenger_name=COALESCE(?,passenger_name), phone=COALESCE(?,phone), " +
                        "email=COALESCE(?,email) WHERE flight_id=? AND seat=? AND cancel_code=?")) {
            p.setString(1, name); p.setString(2, phone); p.setString(3, email);
            p.setString(4, flightId); p.setString(5, seat); p.setString(6, code);
            return p.executeUpdate();
        }
    }

    /** Copie la reservation vers une nouvelle place sans liberer l'ancienne avant verification. */
    public static long copyReservationForMove(String flightId, String oldSeat, String newSeat, String code,
                                              String name, String phone, String email)
            throws SQLException, SeatTakenException {
        try (Connection c = conn()) {
            c.setAutoCommit(false);
            try {
                String currentName, currentPhone, currentEmail;
                try (PreparedStatement p = c.prepareStatement(
                        "SELECT passenger_name, phone, email FROM reservations WHERE flight_id=? AND seat=? AND cancel_code=?")) {
                    p.setString(1, flightId); p.setString(2, oldSeat); p.setString(3, code);
                    try (ResultSet r = p.executeQuery()) {
                        if (!r.next()) { c.rollback(); return -1; }
                        currentName = r.getString(1); currentPhone = r.getString(2); currentEmail = r.getString(3);
                    }
                }
                long createdMs = System.currentTimeMillis();
                try (PreparedStatement p = c.prepareStatement(
                        "INSERT INTO reservations(flight_id,seat,passenger_name,phone,email,cancel_code,created_ms,verified) " +
                                "VALUES(?,?,?,?,?,?,?,0)")) {
                    p.setString(1, flightId); p.setString(2, newSeat);
                    p.setString(3, name == null ? currentName : name);
                    p.setString(4, phone == null ? currentPhone : phone);
                    p.setString(5, email == null ? currentEmail : email);
                    p.setString(6, code); p.setLong(7, createdMs);
                    p.executeUpdate();
                }
                c.commit();
                return createdMs;
            } catch (SQLException e) {
                try { c.rollback(); } catch (SQLException rollback) { e.addSuppressed(rollback); }
                if (duplicate(e)) throw new SeatTakenException();
                throw e;
            }
        }
    }

    public static Map<String, Object> passenger(String flightId, String seat) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement(
                "SELECT passenger_name, phone, email FROM reservations WHERE flight_id=? AND seat=?")) {
            p.setString(1, flightId); p.setString(2, seat);
            try (ResultSet r = p.executeQuery()) {
                if (!r.next()) return null;
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("seat", seat); m.put("name", r.getString(1)); m.put("phone", r.getString(2)); m.put("email", r.getString(3));
                return m;
            }
        }
    }

    /** Retourne {hash, role} ou null si le login n'existe pas. */
    public static String[] user(String login) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT pw_hash, role FROM users WHERE login=?")) {
            p.setString(1, login);
            try (ResultSet r = p.executeQuery()) { return r.next() ? new String[]{r.getString(1), r.getString(2)} : null; }
        }
    }

    public static class ConflictException extends Exception { public ConflictException(String m) { super(m); } }

    public static List<Map<String, Object>> pilots() throws SQLException {
        List<Map<String, Object>> out = new ArrayList<>();
        try (Connection c = conn(); Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT id, name FROM pilots ORDER BY name")) {
            while (r.next()) { Map<String, Object> m = new LinkedHashMap<>(); m.put("id", r.getInt(1)); m.put("name", r.getString(2)); out.add(m); }
        }
        return out;
    }

    public static Integer pilotIdByLogin(String login) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT id FROM pilots WHERE login=?")) {
            p.setString(1, login);
            try (ResultSet r = p.executeQuery()) { return r.next() ? r.getInt(1) : null; }
        }
    }

    /** pilotId == null : tous les vols (personnel). Sinon : plan de vol de ce pilote. */
    public static List<Map<String, Object>> schedule(Integer pilotId) throws SQLException {
        String sql = "SELECT f.id, f.route, f.departure, p.id, p.name FROM flights f " +
                "LEFT JOIN assignments a ON a.flight_id=f.id LEFT JOIN pilots p ON p.id=a.pilot_id" +
                (pilotId != null ? " WHERE p.id=?" : "") + " ORDER BY f.departure";
        List<Map<String, Object>> out = new ArrayList<>();
        try (Connection c = conn(); PreparedStatement ps = c.prepareStatement(sql)) {
            if (pilotId != null) ps.setInt(1, pilotId);
            try (ResultSet r = ps.executeQuery()) {
                while (r.next()) {
                    Map<String, Object> m = new LinkedHashMap<>();
                    m.put("id", r.getString(1)); m.put("route", r.getString(2)); m.put("departure", r.getString(3));
                    m.put("pilotId", r.getObject(4)); m.put("pilotName", r.getString(5));
                    out.add(m);
                }
            }
        }
        return out;
    }

    public static void assign(String flightId, int pilotId) throws SQLException, ConflictException {
        try (Connection c = conn()) {
            c.setAutoCommit(false);
            try {
                String day = null;
                try (PreparedStatement p = c.prepareStatement("SELECT substr(departure,1,10) FROM flights WHERE id=?")) {
                    p.setString(1, flightId);
                    try (ResultSet r = p.executeQuery()) { if (r.next()) day = r.getString(1); }
                }
                if (day == null) throw new ConflictException("Vol inconnu.");
                try (PreparedStatement p = c.prepareStatement("SELECT 1 FROM pilots WHERE id=?")) {
                    p.setInt(1, pilotId);
                    try (ResultSet r = p.executeQuery()) { if (!r.next()) throw new ConflictException("Pilote inconnu."); }
                }
                try (PreparedStatement p = c.prepareStatement("SELECT 1 FROM unavailabilities WHERE pilot_id=? AND day=?")) {
                    p.setInt(1, pilotId); p.setString(2, day);
                    try (ResultSet r = p.executeQuery()) { if (r.next()) throw new ConflictException("Ce pilote est indisponible ce jour-la."); }
                }
                try (PreparedStatement p = c.prepareStatement("DELETE FROM assignments WHERE flight_id=?")) { p.setString(1, flightId); p.executeUpdate(); }
                try (PreparedStatement p = c.prepareStatement("INSERT INTO assignments(flight_id,pilot_id,day) VALUES(?,?,?)")) {
                    p.setString(1, flightId); p.setInt(2, pilotId); p.setString(3, day); p.executeUpdate();
                } catch (SQLException e) {
                    if (duplicate(e)) throw new ConflictException("Ce pilote a deja un vol ce jour-la.");
                    throw e;
                }
                c.commit();
            } catch (SQLException | ConflictException e) {
                c.rollback();
                throw e;
            }
        }
    }

    public static void unassign(String flightId) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("DELETE FROM assignments WHERE flight_id=?")) {
            p.setString(1, flightId); p.executeUpdate();
        }
    }

    public static ScheduleOptimizer.AgencySnapshot schedulingSnapshot(String agency) throws SQLException {
        ScheduleOptimizer.AgencySnapshot snapshot = new ScheduleOptimizer.AgencySnapshot();
        snapshot.agency = agency;
        try (Connection c = conn()) {
            c.setAutoCommit(false);
            try {
                try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT id, route, departure FROM flights ORDER BY id")) {
                    while (r.next()) {
                        ScheduleOptimizer.Flight flight = new ScheduleOptimizer.Flight();
                        flight.id = r.getString(1); flight.route = r.getString(2); flight.departure = r.getString(3);
                        snapshot.flights.add(flight);
                    }
                }
                Map<Integer, String> pilotKeys = new HashMap<>();
                try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT id, name, login FROM pilots ORDER BY id")) {
                    while (r.next()) {
                        int id = r.getInt(1);
                        String key = pilotKey(agency, id, r.getString(3));
                        pilotKeys.put(id, key);
                        ScheduleOptimizer.Pilot pilot = new ScheduleOptimizer.Pilot();
                        pilot.id = id; pilot.key = key; pilot.name = r.getString(2);
                        snapshot.pilots.add(pilot);
                    }
                }
                try (Statement s = c.createStatement(); ResultSet r = s.executeQuery(
                        "SELECT pilot_id, day FROM unavailabilities ORDER BY pilot_id, day")) {
                    while (r.next()) {
                        ScheduleOptimizer.Unavailability unavailability = new ScheduleOptimizer.Unavailability();
                        unavailability.pilotKey = pilotKeys.get(r.getInt(1)); unavailability.day = r.getString(2);
                        snapshot.unavailabilities.add(unavailability);
                    }
                }
                try (Statement s = c.createStatement(); ResultSet r = s.executeQuery(
                        "SELECT flight_id, pilot_id FROM assignments ORDER BY flight_id")) {
                    while (r.next()) {
                        ScheduleOptimizer.Assignment assignment = new ScheduleOptimizer.Assignment();
                        assignment.flightId = r.getString(1); assignment.pilotKey = pilotKeys.get(r.getInt(2));
                        snapshot.assignments.add(assignment);
                    }
                }
                c.commit();
            } catch (SQLException e) {
                c.rollback();
                throw e;
            }
        }
        return snapshot;
    }

    public static void validateSchedule(String agency, Map<String, String> assignments)
            throws SQLException, ConflictException {
        try (Connection c = conn()) {
            checkedAssignments(c, agency, assignments);
        }
    }

    public static void applySchedule(String agency, Map<String, String> assignments)
            throws SQLException, ConflictException {
        try (Connection c = conn()) {
            c.setAutoCommit(false);
            try {
                List<ScheduleAssignment> checked = checkedAssignments(c, agency, assignments);
                try (Statement s = c.createStatement()) { s.executeUpdate("DELETE FROM assignments"); }
                try (PreparedStatement p = c.prepareStatement(
                        "INSERT INTO assignments(flight_id,pilot_id,day) VALUES(?,?,?)")) {
                    for (ScheduleAssignment assignment : checked) {
                        p.setString(1, assignment.flightId); p.setInt(2, assignment.pilotId); p.setString(3, assignment.day);
                        p.addBatch();
                    }
                    p.executeBatch();
                }
                c.commit();
            } catch (SQLException | ConflictException e) {
                try { c.rollback(); } catch (SQLException rollback) { e.addSuppressed(rollback); }
                throw e;
            }
        }
    }

    private static List<ScheduleAssignment> checkedAssignments(Connection c, String agency, Map<String, String> assignments)
            throws SQLException, ConflictException {
        Map<String, String> flightDays = new HashMap<>();
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT id, substr(departure,1,10) FROM flights")) {
            while (r.next()) flightDays.put(r.getString(1), r.getString(2));
        }
        Map<String, Integer> pilotIds = new HashMap<>();
        Map<Integer, String> pilotKeys = new HashMap<>();
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT id, login FROM pilots")) {
            while (r.next()) {
                int id = r.getInt(1);
                String key = pilotKey(agency, id, r.getString(2));
                pilotIds.put(key, id); pilotKeys.put(id, key);
            }
        }
        Set<String> unavailable = new HashSet<>();
        try (Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT pilot_id, day FROM unavailabilities")) {
            while (r.next()) {
                String key = pilotKeys.get(r.getInt(1));
                if (key != null) unavailable.add(key + "\u0000" + r.getString(2));
            }
        }

        List<ScheduleAssignment> checked = new ArrayList<>();
        Set<String> usedPilotDays = new HashSet<>();
        if (assignments == null) return checked;
        for (Map.Entry<String, String> entry : assignments.entrySet()) {
            String flightId = entry.getKey(), pilotKey = entry.getValue(), day = flightDays.get(flightId);
            if (day == null) throw new ConflictException("Vol inconnu dans le plan : " + flightId + ".");
            Integer pilotId = pilotIds.get(pilotKey);
            if (pilotId == null) throw new ConflictException("Pilote indisponible dans cette agence pour le vol " + flightId + ".");
            if (unavailable.contains(pilotKey + "\u0000" + day))
                throw new ConflictException("Le pilote est indisponible le " + day + ".");
            if (!usedPilotDays.add(pilotKey + "\u0000" + day))
                throw new ConflictException("Un pilote ne peut pas assurer deux vols le " + day + ".");
            checked.add(new ScheduleAssignment(flightId, pilotId, day));
        }
        return checked;
    }

    private static String pilotKey(String agency, int id, String login) {
        return login == null || login.isBlank() ? agency + "#" + id : login;
    }

    private record ScheduleAssignment(String flightId, int pilotId, String day) {}

    public static List<String> unavailabilities(int pilotId) throws SQLException {
        List<String> out = new ArrayList<>();
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT day FROM unavailabilities WHERE pilot_id=? ORDER BY day")) {
            p.setInt(1, pilotId);
            try (ResultSet r = p.executeQuery()) { while (r.next()) out.add(r.getString(1)); }
        }
        return out;
    }

    public static void addUnavailability(int pilotId, String day) throws SQLException, ConflictException {
        if (day == null || !day.matches("\\d{4}-\\d{2}-\\d{2}")) throw new ConflictException("Date invalide.");
        try (Connection c = conn(); PreparedStatement chk = c.prepareStatement("SELECT 1 FROM assignments WHERE pilot_id=? AND day=?")) {
            chk.setInt(1, pilotId); chk.setString(2, day);
            try (ResultSet r = chk.executeQuery()) { if (r.next()) throw new ConflictException("Vous etes deja affecte a un vol ce jour-la."); }
            try (PreparedStatement p = c.prepareStatement("INSERT INTO unavailabilities VALUES(?,?) ON CONFLICT DO NOTHING")) {
                p.setInt(1, pilotId); p.setString(2, day); p.executeUpdate();
            }
        }
    }

    public static void removeUnavailability(int pilotId, String day) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("DELETE FROM unavailabilities WHERE pilot_id=? AND day=?")) {
            p.setInt(1, pilotId); p.setString(2, day); p.executeUpdate();
        }
    }

    public static List<String> takenSeats(String flightId) throws SQLException {
        List<String> taken = new ArrayList<>();
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT seat FROM reservations WHERE flight_id=?")) {
            p.setString(1, flightId);
            try (ResultSet r = p.executeQuery()) { while (r.next()) taken.add(r.getString(1)); }
        }
        return taken;
    }

    /** Date de creation de la reservation locale, ou -1 si elle n'existe pas. */
    public static long createdMs(String flightId, String seat) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("SELECT created_ms FROM reservations WHERE flight_id=? AND seat=?")) {
            p.setString(1, flightId); p.setString(2, seat);
            try (ResultSet r = p.executeQuery()) { return r.next() ? r.getLong(1) : -1; }
        }
    }

    public static void markVerified(String flightId, String seat) throws SQLException {
        try (Connection c = conn(); PreparedStatement p = c.prepareStatement("UPDATE reservations SET verified=1 WHERE flight_id=? AND seat=?")) {
            p.setString(1, flightId); p.setString(2, seat); p.executeUpdate();
        }
    }

    /** Reservations faites alors qu'une agence etait injoignable : a re-verifier plus tard. */
    public static List<String[]> unverified() throws SQLException {
        List<String[]> out = new ArrayList<>();
        try (Connection c = conn(); Statement s = c.createStatement(); ResultSet r = s.executeQuery("SELECT flight_id, seat FROM reservations WHERE verified=0")) {
            while (r.next()) out.add(new String[]{r.getString(1), r.getString(2)});
        }
        return out;
    }
}
