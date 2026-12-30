# Same major version as the database service, so pg_dump always matches the server.
FROM postgres:16-alpine

COPY backup.sh /usr/local/bin/backup.sh
RUN chmod 755 /usr/local/bin/backup.sh

STOPSIGNAL SIGTERM
ENTRYPOINT ["/usr/local/bin/backup.sh"]
CMD []
