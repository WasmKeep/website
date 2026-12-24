+++
title = "Features"
description = "What WasmKeep does today, in twenty-one lines: run small programs that survive their server, build with what an app needs, and operate it all."
template = "features.html"

# Each feature is in the release of config.toml, and `link` is the page of
# the documentation that says so. `mini` is a picture of
# templates/partials/mini.html. `short` is its line on the home page.

[[extra.groups]]
id = "run"
name = "Run"
lead = "What you get without writing any of it."

[[extra.groups.items]]
name = "Actors with their own database"
short = "a small program and an SQLite database for each name"
text = "Each room, user or order is a small program with a private SQLite database. Only it can read or write it."
mini = "actor"
link = "concepts.html"

[[extra.groups.items]]
name = "Survives a dead server"
short = "taken over in about 20 seconds"
text = "The others take its actors over in about 20 seconds, with every write you made the safe way."
mini = "survive"
link = "failover-and-scaling.html"

[[extra.groups.items]]
name = "Grows by adding servers"
short = "one more server, on the same bucket"
text = "Start one more on the same bucket. Actors that wake move in by themselves."
mini = "grow"
link = "failover-and-scaling.html#how-it-scales"

[[extra.groups.items]]
name = "Sleeps when idle"
short = "wakes in about a millisecond"
text = "After 30 quiet seconds an actor leaves memory. The next request wakes it in about a millisecond."
mini = "sleep"
link = "concepts.html#life-cycle"

[[extra.groups.items]]
name = "Several apps on one cluster"
short = "each with its own address and data"
text = "Each has its own web address, data and versions. For your own apps, or tenants you trust."
mini = "apps"
link = "reference/node-file.html"

[[extra.groups]]
id = "build"
name = "Build"
lead = "What an app needs, already there."

[[extra.groups.items]]
name = "Six languages"
short = "Rust, TypeScript, Python, Go, C, Zig"
text = "Rust, TypeScript, Python, Go, C and Zig, side by side in one app. D, MoonBit and C# are experimental."
mini = "languages"
link = "languages.html"

[[extra.groups.items]]
name = "WebSockets"
short = "stay open while the actor sleeps"
text = "Live connections meet in one actor, and stay open while it sleeps."
mini = "sockets"
link = "concepts.html#websockets"

[[extra.groups.items]]
name = "Alarms"
short = "ring even if the server died"
text = "An actor sets a time and is woken for it, even if its server died meanwhile. It always rings, now and then twice."
mini = "alarm"
link = "concepts.html#alarms"

[[extra.groups.items]]
name = "Workflows"
short = "long jobs that go on where they stopped"
text = "Long jobs in steps. After a crash, one goes on from the last step it finished. In Rust and TypeScript."
mini = "workflow"
link = "workflows.html"

[[extra.groups.items]]
name = "Key-value and queues"
short = "ready-made, on actors"
text = "Both ready-made, called from every main language. One key-value store spread over many actors is a preview."
mini = "queue"
link = "kv-and-queues.html"

[[extra.groups.items]]
name = "Files"
short = "photos and documents, in your bucket"
text = "Photos, documents and exports live in your bucket. A link lets a browser send or fetch one directly."
mini = "files"
link = "files.html"

[[extra.groups.items]]
name = "PostgreSQL, MySQL, Redis, NATS"
short = "through a pool the servers keep"
text = "Talk to what you already run, through a pool that the servers keep. Your code never sees the password."
mini = "database"
link = "connections.html"

[[extra.groups.items]]
name = "Pages and static files"
short = "served by every server"
text = "HTML, scripts and images go out with your app, and every server serves them."
mini = "pages"
link = "static-assets.html"

[[extra.groups]]
id = "operate"
name = "Operate"
lead = "What you need on the day something goes wrong, and on the others."

[[extra.groups.items]]
name = "Backups"
short = "taken and checked while the app runs"
text = "Back up a running app to another bucket, and have the copy checked."
mini = "backup"
link = "deploy/backup-and-restore.html"

[[extra.groups.items]]
name = "One actor, back in time"
short = "restore one, leave the rest"
text = "Put one actor back to how it was ten minutes ago, while all the others go on."
mini = "restore"
link = "actor-data-access.html#restore-one-actor-while-its-cluster-runs"

[[extra.groups.items]]
name = "Rolling upgrades"
short = "one server at a time"
text = "From 0.17.6 to 0.18 one server at a time, while the app answers."
mini = "upgrade"
link = "cluster-upgrades.html"

[[extra.groups.items]]
name = "Deploy and roll back"
short = "one command each"
text = "One command sends a version to every server; one more brings the last one back."
mini = "deploy"
link = "cluster-deploying.html"

[[extra.groups.items]]
name = "Metrics, traces, inspector"
short = "see what happens, and look inside"
text = "Prometheus metrics, traces across servers, and a local page to look inside an actor."
mini = "watch"
link = "monitoring.html"

[[extra.groups.items]]
name = "Encrypted between servers"
short = "both sides prove who they are"
text = "Servers talk over TLS and each proves who it is (mutual TLS). On by default."
mini = "encrypted"
link = "cluster.html"

[[extra.groups.items]]
name = "Access rules and limits"
short = "who may call what, and how often"
text = "Say which actors the outside may call, and how often one visitor may."
mini = "access"
link = "project-file.html"

[[extra.groups.items]]
name = "Secrets"
short = "sealed, changed without a deploy"
text = "API keys are sealed in the bucket. Change one without a deploy or a restart."
mini = "secret"
link = "cluster-deploying.html#secrets-in-the-bucket"

[[extra.coming]]
name = "Encrypted data in the bucket"
text = "being built, to be turned on for each app: whoever can read the bucket cannot read its actors"

[[extra.coming]]
name = "A browser client"
text = "live updates and reconnection, ready-made"

[[extra.coming]]
name = "A test kit"
text = "write “the server dies here” in a test of your app"

[[extra.coming]]
name = "Limits for each app"
text = "and how much each one uses"
+++
