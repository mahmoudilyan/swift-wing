FROM restic/restic:0.20.0 AS restic

FROM postgres:18.7
RUN apt-get update \
  && apt-get install --yes --no-install-recommends ca-certificates curl \
  && rm -rf /var/lib/apt/lists/*
COPY --from=restic /usr/bin/restic /usr/local/bin/restic
COPY --chmod=755 back-up.sh /usr/local/bin/back-up
COPY --chmod=755 report-failure.sh /usr/local/bin/report-failure
COPY --chmod=755 restore.sh /usr/local/bin/restore
COPY --chmod=755 run-hourly.sh /usr/local/bin/run-hourly
USER postgres
ENTRYPOINT []
CMD ["run-hourly"]
