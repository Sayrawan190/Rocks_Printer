#!/bin/sh
# Takes a database backup every week and keeps the newest four.
# The schedule follows the age of the newest backup file rather than the container's
# uptime, so redeploys and restarts neither skip a week nor create extra backups.
set -eu
umask 077

BACKUP_DIR=/backups
KEEP=4
INTERVAL_SECONDS=$((7 * 24 * 60 * 60))
CHECK_SECONDS=3600

log() { echo "$(date -u '+%Y-%m-%d %H:%M:%S') UTC - $*"; }

# File names carry a sortable UTC timestamp, so name order is age order.
list_newest_first() { find "$BACKUP_DIR" -maxdepth 1 -type f -name 'print_hub-*.dump' | sort -r; }

backup_due() {
  newest=$(list_newest_first | head -n 1)
  [ -z "$newest" ] || [ $(($(date +%s) - $(stat -c %Y "$newest"))) -ge "$INTERVAL_SECONDS" ]
}

take_backup() {
  target="$BACKUP_DIR/print_hub-$(date -u '+%Y-%m-%d_%H%M%S').dump"
  partial="$target.partial"

  # Only a complete, readable dump gets the final name. Old backups are removed after
  # that, so a failing database can never use up the good copies.
  if pg_dump --format=custom --no-owner --no-privileges --file="$partial" \
      --dbname="${DATABASE_URL:-$PGDATABASE}" \
    && pg_restore --file=/dev/null "$partial" \
    && mv "$partial" "$target"; then
    log "Backup saved: $target ($(du -h "$target" | cut -f1))"
  else
    rm -f "$partial"
    log "Backup FAILED. Existing backups were kept; retrying in $((CHECK_SECONDS / 60)) minutes." >&2
    return 1
  fi

  list_newest_first | tail -n "+$((KEEP + 1))" | while IFS= read -r old; do
    rm -f "$old"
    log "Old backup removed: $old"
  done
}

mkdir -p "$BACKUP_DIR"
rm -f "$BACKUP_DIR"/print_hub-*.dump.partial
log "Weekly backups started; keeping the newest $KEEP in $BACKUP_DIR"

while true; do
  if backup_due; then take_backup || true; fi
  sleep "$CHECK_SECONDS"
done
