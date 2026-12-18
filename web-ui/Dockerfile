# Dieses Dockerfile baut nur die Test-Umgebung der Chat-Seite (Stufe "test"). Die Seite selbst braucht
# keinen Build: Der gateway kopiert web-ui/public unveraendert in sein Image (gateway/Dockerfile).
# Auf dem Rechner ist weder Node noch npm noetig, alles laeuft im Container.
#
# Aufruf: docker compose --profile test run --rm web-ui-test
FROM node:22-alpine AS test
WORKDIR /app

# Zuerst nur die Abhaengigkeiten (jsdom). "npm ci" installiert genau die Versionen aus package-lock.json.
COPY package.json package-lock.json ./
RUN npm ci

# Danach die Seite und die Tests.
COPY public public
COPY test test

CMD ["npm", "test"]
