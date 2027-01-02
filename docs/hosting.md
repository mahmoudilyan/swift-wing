# Hosting

How to run Swiftwing on one server, update it, back it up and get it back. [go-live.md](go-live.md) lists what the owner has to arrange before customers can use it.

## What runs

`deploy/compose.yaml` describes everything on the server. The `compose.yaml` at the top of the repository is only for development.

| Service    | What it does                                             | Reachable from                      |
| ---------- | -------------------------------------------------------- | ----------------------------------- |
| `caddy`    | HTTPS proxy. Gets and renews the certificate by itself   | The internet, ports 80 and 443      |
| `web`      | Web app                                                  | `caddy`                             |
| `api`      | API                                                      | `web`                               |
| `worker`   | Lookups, workflows, signals, emails                      | Nobody. It calls out                |
| `postgres` | Postgres 18 with the databases of Swiftwing and Temporal | `api`, `worker`, `temporal`, backup |
| `temporal` | Temporal server, with 512 history shards                 | `api`, `worker`                     |
| `backup`   | Stores all databases off the server every hour           | Nobody. It calls out                |

`migrate` and `temporal-tools` run only when a script calls them. Postgres and Temporal are in a network without internet. The web app, the API and the worker run as a normal user with a file system they cannot change.

The database user `swiftwing` owns only the database of the app, `temporal` only the two of Temporal.

## Set up a server

You need a server with Linux, at least 4 GB of memory, or 8 GB when it also builds the images, and 40 GB of disk. All images run on x86 and ARM.

1. Point the domain at the server, with an A record and, for IPv6, an AAAA record.
2. Install [Docker Engine](https://docs.docker.com/engine/install/) 28 or newer with the Compose plugin, and git. Turn on automatic security updates of the system.
3. In the firewall of Hetzner, allow port 22 only from your own address, and 80 (TCP) and 443 (TCP and UDP) from everywhere. Sign in with an SSH key, not with a password.
4. Create a storage bucket that speaks S3, in another place than the server, and a key that can only use this bucket.
5. Get the code and fill in the settings:

```sh
git clone https://github.com/mahmoudilyan/swift-wing.git
cd swift-wing
cp deploy/.env.example deploy/.env
chmod 600 deploy/.env
```

6. Start it. This builds the images, which takes some minutes:

```sh
./deploy/deploy.sh
```

7. Check the first backup, see [Backups](#backups).

### Settings

Everything above the first `#` in `deploy/.env.example` is required. Compose names what is missing. Put values with spaces, `$` or `#` in single quotes.

| Setting                                                                              | Value                                                                                                                                                                  |
| ------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `DOMAIN`                                                                             | Domain without `https://`. `APP_URL` is made from it.                                                                                                                  |
| `OWNER_EMAIL`                                                                        | Gets an email when a backup fails, and messages about the certificate.                                                                                                 |
| `CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY`                                          | Keys of the production instance. The publishable key becomes part of the web image, so build again after changing it.                                                  |
| `POSTGRES_PASSWORD`, `SWIFTWING_DATABASE_PASSWORD`, `TEMPORAL_DATABASE_PASSWORD`     | Three different ones, each from `openssl rand -hex 32`. Use only letters and digits. They are set when Postgres starts for the first time.                             |
| `CONNECTION_KEY`                                                                     | From `openssl rand -base64 32`. Encrypts the connected accounts.                                                                                                       |
| `DEFAULT_MONTHLY_ALLOWANCE_MICROS`                                                   | What a new workspace may spend each month, in millionths of a dollar. 1000000 are 100 credits.                                                                         |
| `SMTP_URL`, `EMAIL_FROM`                                                             | For example `smtp://user:password@mail.example:587` and `'Swiftwing <hello@swiftwing.example>'`. Hetzner blocks ports 25 and 465. Write `@` in the user name as `%40`. |
| `RESTIC_REPOSITORY`, `RESTIC_PASSWORD`, `AWS_ACCESS_KEY_ID`, `AWS_SECRET_ACCESS_KEY` | Where backups go, for example `s3:https://storage.example/bucket`, the password that encrypts them, from `openssl rand -hex 32`, and the key of the bucket.            |
| `AWS_DEFAULT_REGION`                                                                 | Only when the storage asks for it.                                                                                                                                     |
| `IMAGE_PREFIX`                                                                       | Only when images come from a registry, see [Build somewhere else](#build-somewhere-else).                                                                              |

The [README](../README.md#settings) explains all others.

### Keep the keys

Without `RESTIC_PASSWORD` no backup can be opened. Without `CONNECTION_KEY` every customer has to connect Slack, HubSpot, Calendly and ad accounts again. Neither is in the backups, and no script stores them anywhere.

- Keep a copy of `deploy/.env` in a password manager that also opens when the server is gone. Update it after each change.
- Never put it in the storage bucket, in the repository or in an email. Whoever has the backups, their password and `CONNECTION_KEY` can use the accounts of your customers.

## Deploy a version

```sh
git pull
./deploy/deploy.sh
```

The script does this:

1. It builds the images and gives them a version, such as `20261229-061234-518a237`.
2. It waits up to 10 minutes for a running backup, because a restart of Postgres would break it, and a migration and a backup can block each other.
3. It starts Postgres and Temporal, and updates the tables of Temporal.
4. It runs the migrations of the new version. They run in one transaction. When one fails, nothing changed and the old version was never stopped.
5. It replaces the backup, the worker, the API and the web app, one after another, and waits up to 2 minutes until all are healthy. If they are not, it shows their last logs and starts the version before again, the API and the web app first. The script looks at the health of each service itself, because `docker compose up --wait` also reports success when its time limit is over.
6. It loads the settings of the proxy and removes images older than the last two versions.

Visitors wait a few seconds while the web app restarts, because the proxy tries again for 20 seconds. The worker gets 45 seconds to finish what it does, and the web app keeps running in that time.

A lost connection does not stop the script. It goes on, and starts the version before again when the new one is not healthy. Sign in again and read `deploy/deploy.log`, which holds everything the last deploy said. `deploy/.deploying` exists while a deploy runs.

Ctrl-C ends the script. Before step 5 the old version simply keeps running. During step 5 the script starts the version before again. That can take some minutes, and pressing Ctrl-C again changes nothing.

Never end the script with `kill -9`, because then nothing goes back by itself. If that happened, or the server went down during a deploy, start the last good version again:

```sh
rmdir deploy/.deploying
./deploy/compose.sh rm --stop --force web api worker backup
./deploy/deploy.sh "$(cat deploy/.version)"
```

To go back to an older version whose images are still there, name it: `./deploy/deploy.sh 20261229-061234-518a237`. The running version is in `deploy/.version`.

Going back changes the program, never the tables. That is why **a migration must suit the version before it**. Add a column in one release and remove the old one in a later release. When a release changes or deletes data, make a backup right before it.

### A version that must not run next to the one before

The old version normally keeps running during the migrations, and comes back when the new one is not healthy. That is wrong for the versions in this table, because the old program writes data that the new one reads wrongly, and nothing corrects it later. A server whose first version already holds the migration needs nothing of this.

| Migration                 | Why                                                                                                                                                                                                        |
| ------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `0025_detail-origins`     | The version before does not store where a detail came from. An email or phone that it finds after the migration counts for good as the customer's own, and could be sent to ad platforms.                  |
| `0027_found-contacts`     | The version before does not remember what it finds. An email or phone that it finds after the migration counts as the customer's own when it comes back in a file, and could be sent to ad platforms.      |
| `0028_one-origin`         | The migration drops the column `has_found_contacts`, which the version before still reads and writes. On these tables it can neither read nor add a lead.                                                  |
| `0030_one-left-out-count` | The migration drops the column `without_details_count`, which the version before still reads and writes. Its audiences can't be updated on these tables, and it sends people by rules that no longer hold. |

Stop the old version first and make a backup. Without `deploy/.version` the script has nothing to go back to. The app is away until the new version runs.

```sh
cat deploy/.version
./deploy/compose.sh stop web api worker
./deploy/compose.sh exec backup back-up
./deploy/compose.sh stop backup
rm deploy/.version
./deploy/deploy.sh
```

- Note the ID of this backup, which `back-up` prints as "snapshot ... saved".
- Without `deploy/.version` the script does not wait for a running backup, and a migration and a backup can block each other. So the service `backup` is stopped too. The script starts it again.
- Until the new version runs, `./deploy/compose.sh` does not know the version. Put the old one in front, for example `SWIFTWING_VERSION=20261229-061234-518a237 ./deploy/compose.sh ps`.
- When the migration fails, nothing changed. Start the old version again with its name from the first line: `./deploy/deploy.sh 20261229-061234-518a237`.
- When the new version is not healthy, correct it and deploy again. Never start the version before on these tables. If there is no other way, [restore](#restore) the backup first, with its ID and the old version: `./deploy/restore.sh <ID> 20261229-061234-518a237`. `latest` can be a backup that the new version made.

After a change in `deploy/.env`, run `./deploy/deploy.sh "$(cat deploy/.version)"`. There is no version to go back to in this case, so correct the setting and run it again.

### Build somewhere else

A server with 4 GB is too small to build. The GitHub workflow `images` builds the images and stores them in the registry of the repository. It runs only when somebody starts it under Actions. It never runs on a push, and does not deploy.

1. Set the repository variable `PRODUCTION_CLERK_PUBLISHABLE_KEY`. It is public, not a secret.
2. Set `IMAGE_PREFIX=ghcr.io/<owner>/<repository>` in `deploy/.env`. If the images are private, run `docker login ghcr.io` once on the server.
3. Start the workflow, then run `git pull` and `./deploy/deploy.sh <version>` on the server. The summary of the workflow names the version.

### Commands

`./deploy/compose.sh` is `docker compose` with the running version filled in.

| To                               | Run                                                                                 |
| -------------------------------- | ----------------------------------------------------------------------------------- |
| See what runs and is healthy     | `./deploy/compose.sh ps`                                                            |
| Read logs                        | `./deploy/compose.sh logs --since 1h api worker`                                    |
| Give a workspace more credits    | `./deploy/compose.sh exec api node dist/set-allowance.js --workspace <id> --to 500` |
| Resume runs after a data problem | `./deploy/compose.sh exec worker node dist/resume-paused.js`                        |
| List the workflows of Temporal   | `./deploy/compose.sh run --rm temporal-tools temporal workflow list`                |
| Stop everything, keep the data   | `./deploy/compose.sh down`. Never add `--volumes`                                   |

Logs are kept up to 100 MB for each service. Everything starts again by itself after a restart of the server.

## Health checks

| Address                       | Says                                                                                                                            |
| ----------------------------- | ------------------------------------------------------------------------------------------------------------------------------- |
| `https://<domain>/health`     | The web app runs. It asks nobody else.                                                                                          |
| `https://<domain>/ready`      | 200 when the web app reaches the API, and the API reaches Postgres and Temporal. 503 otherwise. It never says why, the logs do. |
| Port 3002 inside the `worker` | 200 when the worker reaches Postgres and Temporal and takes work from every queue. Set with `HEALTH_PORT`, off without it.      |

An answer of `/ready` is used again for 5 seconds, so nobody can load the database with it. Let a service outside the server ask `/ready` every minute. An email about a failed backup can only be sent while the server runs, so this is the only alarm for a server that is gone.

Docker does not restart an unhealthy service, because a restart does not bring back Postgres. They get healthy again by themselves once Postgres and Temporal are back.

## Backups

Every full hour the service `backup` reads the three databases, encrypts them on the server, sends them to the storage, and keeps the last 24 hourly and 30 daily ones. You lose at most one hour of data, and one more for each backup that failed right before.

```sh
./deploy/compose.sh exec backup back-up
./deploy/compose.sh exec backup restic snapshots
```

The first command makes a backup now, the second lists them. Times are in UTC.

When a backup fails, `OWNER_EMAIL` gets an email that names the step, once for each failed hour. This includes a backup that takes longer than 50 minutes, and one that is cut off because its container stops. When the storage does not answer, restic tries again for about 15 minutes first.

`pg_dump` and [restic](https://restic.net) do the work. We chose `pg_dump` because its files also open on another processor or a newer Postgres, and restic because one tool encrypts, sends to S3, stores only what changed, and removes old backups. With age we would have to write the last three ourselves.

The databases are read one after another, Temporal first. So the app is always a few seconds newer than Temporal in a backup. After a restore, Temporal repeats the last steps, and those are safe to repeat, see [Background work](background-work.md).

## Restore

Do this when the server or its data is lost.

1. **Make sure the old server is off.** Two servers with the same data would send every message twice.
2. [Set up a server](#set-up-a-server) up to step 5, with the `deploy/.env` from your password manager. The three database passwords may be new ones.
3. Prepare the images, list the backups and choose one:

```sh
version=$(./deploy/prepare-version.sh)
SWIFTWING_VERSION=$version ./deploy/compose.sh run --rm --no-deps backup restic snapshots
./deploy/restore.sh latest "$version"
```

Use an ID from the list in place of `latest` for an older one. The script stops when anything already runs, or when a database is not empty. It restores, then deploys as usual.

4. Point the domain at the new server.
5. Sign in, and look at a list, the credits under Settings, Plan and credits, and a run.

What happened after the backup is gone. Later payments of customers who already paid before come back from Stripe within a day. For a customer who paid for the first time after the backup, open the events of the webhook in Stripe and send them again. Messages and contacts that were sent in that time may be sent once more.

To restore on a server that still has broken data, make a last backup if you can, then stop everything with `./deploy/compose.sh down` and remove the database with `docker volume rm swiftwing_postgres`. This cannot be undone.

### Practise it

Once a month, on another computer with Docker. This opens the backup without starting the app, so it sends nothing, pays for nothing and writes nothing to the storage:

```sh
export COMPOSE_PROJECT_NAME=swiftwing-practice
export SWIFTWING_VERSION=$(./deploy/prepare-version.sh)
./deploy/compose.sh up --detach --wait postgres
./deploy/compose.sh run --rm --no-deps backup restore latest
./deploy/compose.sh up --detach --wait temporal
./deploy/compose.sh run --rm temporal-tools temporal workflow list
./deploy/compose.sh exec postgres psql --username postgres swiftwing \
  --command 'select max(created_at) from sheet_rows'
./deploy/compose.sh --profile '*' down --volumes
```

Never run `restore.sh` or `deploy.sh` for practice with the real `deploy/.env`. They start the worker and the backup.

## Upgrades

Do one at a time, never together with a new version of the app, and make a backup first.

- **System and Docker**: restart the server when an update asks for it. Everything comes back by itself.
- **Postgres 18.x**: change the version in `deploy/compose.yaml` and `deploy/images/backup.dockerfile`, then deploy. Everything waits for some seconds.
- **Postgres 19 and later** cannot read the files of 18. Stop the app with `./deploy/compose.sh stop web api worker temporal`, make a backup, and check that it is in the list. Then remove the old volume as described under [Restore](#restore), change both versions and run `./deploy/restore.sh latest`.
- **Temporal**: go up [one minor version at a time](https://docs.temporal.io/self-hosted-guide/upgrade-server), always to its last patch, for example 1.32.4, 1.33.x, 1.34.x. Read the release notes, change both images in `deploy/compose.yaml`, and deploy. The script updates the tables before the new server starts. Never go back to an older Temporal.
- **`NUM_HISTORY_SHARDS`** is fixed at the first start. Never change it.
- **Keys**: the README explains how to [change `CONNECTION_KEY`](../README.md#connected-accounts). Changing a database password in `deploy/.env` is not enough, change it in Postgres too, with `\password <user>` in `psql`.
