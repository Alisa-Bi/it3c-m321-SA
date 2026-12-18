# Image des gateway: nginx mit der Konfiguration und der fertigen Seite.
# Build-Kontext ist das Repository-Root (siehe docker-compose.yml), weil die Seite aus web-ui/public
# und die Konfiguration aus gateway/ stammen. Ein Build-Werkzeug (npm, Java) wird hier nicht gebraucht.
FROM nginx:1.27-alpine

# Die Konfiguration ersetzt die Standard-Konfiguration von nginx.
COPY gateway/nginx.conf /etc/nginx/conf.d/default.conf
COPY gateway/security-headers.conf /etc/nginx/security-headers.conf

# Die Seite (HTML, CSS, JavaScript), wie sie der Browser bekommt.
COPY web-ui/public /usr/share/nginx/html

EXPOSE 80
