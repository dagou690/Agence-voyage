package ci.baobab;

import java.util.ArrayDeque;
import java.util.Deque;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;

/**
 * Limite les essais ratés par adresse IP sur une fenêtre glissante :
 * empêche de deviner un mot de passe ou un code de réservation (8 caractères) en boucle.
 * Seuls les échecs comptent : un client qui se trompe une fois n'est pas gêné.
 */
final class Throttle {
    private final int max;
    private final long windowMs;
    private final Map<String, Deque<Long>> fails = new ConcurrentHashMap<>();

    Throttle(int max, long windowMs) { this.max = max; this.windowMs = windowMs; }

    /** Vrai si cette adresse a épuisé ses essais : la requête doit être refusée (429). */
    boolean blocked(String ip) {
        Deque<Long> d = fails.get(ip);
        if (d == null) return false;
        synchronized (d) { prune(d, System.currentTimeMillis()); return d.size() >= max; }
    }

    void fail(String ip) {
        Deque<Long> d = fails.computeIfAbsent(ip, k -> new ArrayDeque<>());
        synchronized (d) { long now = System.currentTimeMillis(); prune(d, now); d.addLast(now); }
    }

    /** Secondes avant le prochain essai autorisé (en-tête Retry-After). */
    long retryAfter(String ip) {
        Deque<Long> d = fails.get(ip);
        if (d == null) return 0;
        synchronized (d) { Long first = d.peekFirst(); return first == null ? 0 : Math.max(1, (first + windowMs - System.currentTimeMillis()) / 1000); }
    }

    /** Nettoyage périodique des adresses sans échec récent. */
    void sweep() {
        long now = System.currentTimeMillis();
        fails.entrySet().removeIf(e -> { synchronized (e.getValue()) { prune(e.getValue(), now); return e.getValue().isEmpty(); } });
    }

    private void prune(Deque<Long> d, long now) { while (!d.isEmpty() && now - d.peekFirst() > windowMs) d.pollFirst(); }
}
