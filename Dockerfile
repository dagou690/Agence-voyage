# syntax=docker/dockerfile:1
# Baobab Voyages – image d'une agence (serveur Javalin + SQLite + site statique).
# Construction :  docker build -t baobab-voyages .
# Lancement    :  docker run -p 7070:7070 --env-file .env -v baobab-data:/data baobab-voyages

# ---------- 1. Compilation (Maven + JDK 21), tests unitaires compris ----------
FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /src
# Les dépendances d'abord : cette couche reste en cache tant que pom.xml ne change pas.
COPY pom.xml .
RUN mvn -B -q dependency:go-offline
COPY src ./src
RUN mvn -B -q package \
 && mvn -B -q dependency:copy-dependencies -DincludeScope=runtime -DoutputDirectory=target/lib

# ---------- 2. Exécution (JRE seul, utilisateur non administrateur) ----------
FROM eclipse-temurin:21-jre
LABEL org.opencontainers.image.title="Baobab Voyages" \
      org.opencontainers.image.description="Agence de voyages distribuée : réservation de places et planning des pilotes"
RUN groupadd --system baobab && useradd --system --gid baobab --home-dir /app baobab \
 && mkdir -p /data && chown baobab:baobab /data
WORKDIR /app
COPY --from=build /src/target/lib ./lib
COPY --from=build /src/target/agence-voyages-1.0.jar ./app.jar

# Valeurs par défaut ; les vraies valeurs viennent de .env (voir .env.example).
ENV BV_PORT=7070 \
    BV_DB_PATH=/data/agence.db \
    BV_AGENCY_ID=agence1 \
    JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=75 -Dfile.encoding=UTF-8"

# La base SQLite vit dans un volume : elle survit aux mises à jour du conteneur.
VOLUME ["/data"]
EXPOSE 7070
USER baobab

# Sonde de santé sans outil supplémentaire : requête HTTP via /dev/tcp de bash.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD bash -c 'exec 3<>/dev/tcp/127.0.0.1/${BV_PORT:-7070} && printf "GET /api/health HTTP/1.0\r\nHost: localhost\r\n\r\n" >&3 && head -n1 <&3 | grep -q " 200 "'

ENTRYPOINT ["java", "-cp", "app.jar:lib/*", "ci.baobab.Main"]
