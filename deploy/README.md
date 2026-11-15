# Deploying Sethly

Production runs on the AWS Lightsail server (Ubuntu 24.04, Docker) at
`/opt/tanishq/sethly`, a clone of this repo. Supabase holds all data, so the
server only runs the Next.js container.

```
internet ─▶ kind-donation-nginx-1 (ports 80/443, shared)
               │  sites from /opt/tanishq/nginx/sites/*.conf
               └─▶ sethly-web:3000   (network "tanishq-proxy")
```

The nginx container belongs to the kind-donation stack (rrrdonation.com). Sethly
only adds `/opt/tanishq/nginx/sites/sethly.in.conf`; the scripts test every
nginx change and roll back if nginx rejects it.

## Files

| File | What it does |
| --- | --- |
| `Dockerfile` | Builds the app. The env file is a build secret, never a layer. |
| `deploy/docker-compose.yml` | Runs `sethly-web` (127.0.0.1:3100 on the host for checks). |
| `deploy/deploy.sh` | `git pull`, rebuild, restart, wait for healthy, install the nginx site. |
| `deploy/enable-ssl.sh` | Issues the Let's Encrypt cert and switches nginx to HTTPS. |
| `deploy/nginx/*.conf` | The HTTP stage and the HTTPS site for sethly.in. |

## First time

1. Clone into `/opt/tanishq/sethly`. Create `/opt/tanishq/sethly/.env.production`
   from `.env.example` (`chmod 600`), with `NEXT_PUBLIC_APP_URL=https://sethly.in`.
2. `bash /opt/tanishq/sethly/deploy/deploy.sh --no-pull`
3. Point DNS at the server: `A sethly.in` and `A www.sethly.in` → the server's static IP.
4. `sudo bash /opt/tanishq/sethly/deploy/enable-ssl.sh`
5. In Supabase → Authentication → URL Configuration, set the Site URL to
   `https://sethly.in` and add `https://sethly.in/**` to the redirect URLs.

## Updating

Push to `main`, then on the server:

```
bash /opt/tanishq/sethly/deploy/deploy.sh
```

Logs: `docker compose -f /opt/tanishq/sethly/deploy/docker-compose.yml logs -f --tail 100`

`NEXT_PUBLIC_*` values are baked in at build time, so after changing them in
`.env.production` run `deploy.sh` again (a restart alone is not enough).
