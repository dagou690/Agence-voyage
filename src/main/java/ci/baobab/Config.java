package ci.baobab;

import java.io.File;
import java.io.IOException;
import java.net.URI;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

/**
 * Configuration de l'agence. Ordre de priorite : argument de la ligne de commande, puis variable
 * d'environnement (voir .env.example), puis valeur par defaut pour la demonstration locale.
 * Arguments acceptes (compatibles avec le README) : port fichier-base identifiant-agence [URL-des-pairs].
 */
public final class Config {
    /** Cle de demonstration : a remplacer par BV_AGENCY_KEY des que plusieurs agences communiquent. */
    static final String DEMO_KEY = "baobab-interne";

    final int port;
    final String dbPath;
    /** URL JDBC PostgreSQL (BV_DB_URL) ; null = base SQLite dans dbPath. */
    final String dbUrl;
    final String dbUser;
    final String dbPassword;
    final String agencyId;
    final List<String> peers = new ArrayList<>();
    final String agencyKey;
    final boolean demoData;
    final long sessionMs;
    final String staffPassword;
    final String pilotPassword;

    Config(String[] args) {
        port = Integer.parseInt(pick(args, 0, "BV_PORT", env("PORT", "7070")));
        dbPath = pick(args, 1, "BV_DB_PATH", "agence1.db");
        String rawUrl = env("BV_DB_URL", null);
        String user = env("BV_DB_USER", null), password = env("BV_DB_PASSWORD", null);
        if (rawUrl != null && rawUrl.matches("(?i)^postgres(ql)?://.*")) {
            // Forme des hebergeurs (Neon, Render, Supabase...) : postgresql://user:motdepasse@hote:5432/base?sslmode=require
            URI u = URI.create(rawUrl);
            if (u.getRawUserInfo() != null) {
                String[] ui = u.getRawUserInfo().split(":", 2);
                if (user == null) user = decode(ui[0]);
                if (password == null && ui.length > 1) password = decode(ui[1]);
            }
            rawUrl = "jdbc:postgresql://" + u.getHost() + (u.getPort() > 0 ? ":" + u.getPort() : "")
                    + u.getRawPath() + (u.getRawQuery() != null ? "?" + u.getRawQuery() : "");
        }
        if (rawUrl != null && !rawUrl.startsWith("jdbc:postgresql://"))
            throw new IllegalArgumentException("BV_DB_URL doit commencer par jdbc:postgresql:// ou postgresql://");
        dbUrl = rawUrl; dbUser = user; dbPassword = password;
        agencyId = pick(args, 2, "BV_AGENCY_ID", "agence1");
        for (String u : pick(args, 3, "BV_PEERS", "").split(","))
            if (!u.isBlank()) peers.add(u.trim().replaceAll("/+$", ""));
        agencyKey = env("BV_AGENCY_KEY", DEMO_KEY);
        // Par defaut, seule la premiere agence charge les reservations de demonstration
        // (sinon toutes les agences auraient les memes places occupees).
        demoData = Boolean.parseBoolean(env("BV_DEMO_DATA", String.valueOf(agencyId.equals("agence1"))));
        sessionMs = (long) (Double.parseDouble(env("BV_SESSION_HOURS", "8")) * 3_600_000L);
        staffPassword = env("BV_STAFF_PASSWORD", "agence2026");
        pilotPassword = env("BV_PILOT_PASSWORD", "cockpit");

        if (port < 1 || port > 65535) throw new IllegalArgumentException("Port invalide : " + port);
        if (sessionMs <= 0) throw new IllegalArgumentException("BV_SESSION_HOURS doit etre positif.");
        File parent = dbUrl != null ? null : new File(dbPath).getAbsoluteFile().getParentFile();
        if (parent != null && !parent.exists() && !parent.mkdirs())
            throw new IllegalStateException("Dossier de la base impossible a creer : " + parent);
    }

    /** Avertissements affiches au demarrage (configuration de demonstration utilisee hors demonstration). */
    void warnings() {
        if (agencyKey.equals(DEMO_KEY) && !peers.isEmpty())
            System.out.println("ATTENTION : BV_AGENCY_KEY n'est pas definie, la cle de demonstration est utilisee entre agences.");
        if (agencyKey.length() < 16 && !agencyKey.equals(DEMO_KEY))
            System.out.println("ATTENTION : BV_AGENCY_KEY est courte (16 caracteres minimum conseilles).");
        if (staffPassword.equals("agence2026") || pilotPassword.equals("cockpit"))
            System.out.println("Comptes de demonstration actifs (BV_STAFF_PASSWORD / BV_PILOT_PASSWORD non definis).");
    }

    private static String decode(String s) { return URLDecoder.decode(s, StandardCharsets.UTF_8); }

    /** Variables du fichier .env du dossier courant (lancement sans Docker). Une vraie variable d'environnement reste prioritaire. */
    private static final Map<String, String> DOTENV = loadDotenv(Path.of(".env"));

    static Map<String, String> loadDotenv(Path file) {
        Map<String, String> m = new HashMap<>();
        if (!Files.isRegularFile(file)) return m;
        try {
            for (String line : Files.readAllLines(file, StandardCharsets.UTF_8)) {
                line = line.strip();
                if (line.startsWith("export ")) line = line.substring(7).strip();
                int eq = line.indexOf('=');
                if (line.isEmpty() || line.startsWith("#") || eq < 1) continue;
                String v = line.substring(eq + 1).strip();
                if (v.length() >= 2 && (v.startsWith("\"") && v.endsWith("\"") || v.startsWith("'") && v.endsWith("'")))
                    v = v.substring(1, v.length() - 1);
                m.put(line.substring(0, eq).strip(), v);
            }
        } catch (IOException e) {
            System.out.println("ATTENTION : fichier .env illisible (" + e.getMessage() + ").");
        }
        return m;
    }

    private static String env(String name, String def) {
        String v = System.getenv(name);
        if (v == null || v.isBlank()) v = DOTENV.get(name);
        return v == null || v.isBlank() ? def : v.trim();
    }
    private static String pick(String[] args, int i, String envName, String def) {
        return args.length > i && !args[i].isBlank() ? args[i] : env(envName, def);
    }
}
