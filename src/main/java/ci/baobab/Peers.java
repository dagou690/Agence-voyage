package ci.baobab;

import com.fasterxml.jackson.databind.JsonNode;
import com.fasterxml.jackson.databind.ObjectMapper;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.time.Duration;
import java.util.*;
import java.util.concurrent.CompletableFuture;

/** Communication entre les serveurs des agences. Toute agence injoignable est simplement ignoree (tolerance aux pannes). */
public class Peers {
    public record Resp(int status, JsonNode body) {
        boolean down() { return status < 0; }
        boolean ok() { return status >= 200 && status < 300; }
    }
    public enum Verdict { OK, LOST, PENDING }

    static String agencyId = "agence1";
    static final List<String> urls = new ArrayList<>();
    static String KEY = Config.DEMO_KEY;   // secret partage entre agences (BV_AGENCY_KEY)
    static final ObjectMapper JSON = new ObjectMapper();
    static final HttpClient http = HttpClient.newBuilder().connectTimeout(Duration.ofMillis(600)).build();

    static Resp call(String base, String method, String path) {
        try {
            HttpRequest rq = HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofMillis(1200))
                    .header("X-Agency-Key", KEY).method(method, HttpRequest.BodyPublishers.noBody()).build();
            HttpResponse<String> r = http.send(rq, HttpResponse.BodyHandlers.ofString());
            JsonNode b = null;
            if (r.body() != null && !r.body().isBlank()) { try { b = JSON.readTree(r.body()); } catch (Exception ignored) {} }
            return new Resp(r.statusCode(), b);
        } catch (Exception e) {
            return new Resp(-1, null);   // agence injoignable
        }
    }

    static Resp callJson(String base, String method, String path, Object body) {
        try {
            String json = JSON.writeValueAsString(body);
            HttpRequest rq = HttpRequest.newBuilder(URI.create(base + path)).timeout(Duration.ofMillis(3000))
                    .header("X-Agency-Key", KEY).header("Content-Type", "application/json")
                    .method(method, HttpRequest.BodyPublishers.ofString(json)).build();
            HttpResponse<String> r = http.send(rq, HttpResponse.BodyHandlers.ofString());
            JsonNode response = null;
            if (r.body() != null && !r.body().isBlank()) {
                try { response = JSON.readTree(r.body()); } catch (Exception ignored) {}
            }
            return new Resp(r.statusCode(), response);
        } catch (Exception e) {
            return new Resp(-1, null);
        }
    }

    /** Envoie la meme requete a toutes les agences en parallele. */
    static Map<String, Resp> requestAll(String method, String path) {
        Map<String, CompletableFuture<Resp>> fs = new LinkedHashMap<>();
        for (String u : urls) fs.put(u, CompletableFuture.supplyAsync(() -> call(u, method, path)));
        Map<String, Resp> out = new LinkedHashMap<>();
        fs.forEach((u, f) -> out.put(u, f.join()));
        return out;
    }

    static Map<String, Resp> requestAllJson(String method, String path, Object body) {
        Map<String, CompletableFuture<Resp>> fs = new LinkedHashMap<>();
        for (String u : urls) fs.put(u, CompletableFuture.supplyAsync(() -> callJson(u, method, path, body)));
        Map<String, Resp> out = new LinkedHashMap<>();
        fs.forEach((u, f) -> out.put(u, f.join()));
        return out;
    }

    /**
     * Apres une reservation locale, verifie qu'aucune autre agence n'a deja la place.
     * La plus ancienne reservation gagne (egalite : nom d'agence le plus petit).
     */
    static Verdict verify(String fid, String seat, long myMs) {
        boolean allUp = true;
        for (Resp r : requestAll("GET", "/internal/flights/" + fid + "/seats/" + seat + "/info").values()) {
            if (r.down()) { allUp = false; continue; }
            if (r.status() == 200 && r.body() != null) {
                long peerMs = r.body().get("createdMs").asLong();
                String peerAg = r.body().get("agency").asText();
                if (peerMs < myMs || (peerMs == myMs && peerAg.compareTo(agencyId) < 0)) return Verdict.LOST;
            }
        }
        return allUp ? Verdict.OK : Verdict.PENDING;
    }

    static Map<String, Object> findPassenger(String fid, String seat) {
        for (Resp r : requestAll("GET", "/internal/flights/" + fid + "/seats/" + seat + "/passenger").values()) {
            if (r.ok() && r.body() != null) {
                Map<String, Object> m = new LinkedHashMap<>();
                m.put("seat", seat);
                m.put("name", r.body().path("name").asText(""));
                m.put("phone", r.body().path("phone").asText(""));
                m.put("email", r.body().path("email").asText(""));
                return m;
            }
        }
        return null;
    }

    static boolean forwardCancel(String fid, String seat) {
        for (Resp r : requestAll("DELETE", "/internal/flights/" + fid + "/reservations/" + seat).values())
            if (r.ok()) return true;
        return false;
    }
}
