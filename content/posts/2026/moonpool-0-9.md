+++
title = "Moonpool 0.9: no longer a hobby project"
description = "TODO: one sentence for social media"
date = 2026-12-09
path = "posts/moonpool-0-9"
draft = true
[taxonomies]
tags = ["moonpool", "rust", "simulation", "deterministic", "testing", "distributed-systems", "personal"]
+++

Moonpool, my deterministic simulation testing framework for Rust, is now in 0.9.0, and I am very happy to say that it moved from hobby-grade to useful to other people. This is an important milestone for me, so it is time to share a bit more about it. After all, I have been teasing Moonpool on this blog for more than a year:

- September 2025, in [Testing: prevention vs discovery](/posts/testing-prevention-vs-discovery/): "Moonpool is definitely hobby-grade"
- December 2025, in [my 2025 year in review](/posts/2025-year-in-review/): "Maybe it becomes something others can use. Maybe it stays a hobby project."
- May 2026, in [my BugBash 2026 retrospective](/posts/bugbash-2026/): "my own hobby-grade DST framework in Rust"

If you are new to **deterministic simulation testing** (DST), the idea is to run a whole distributed system inside a single thread, where the simulator owns the time, the network, the disks and the randomness. It injects faults like partitions, crashes and slow disks, and because everything comes from one seed, a failing run can be replayed exactly as many times as you need to debug it. The most important part is that it discovers the **unknown unknowns**: the tests we write only cover the failures we already imagined, and a simulator running thousands of seeds finds the combinations of faults and timings that nobody thought about. I explained why I think it matters in [What if we embraced simulation-driven development?](/posts/simulation-driven-development/), and I collected the talks and papers that taught me in [So, You Want to Learn More About Deterministic Simulation Testing?](/posts/learn-about-dst/).

The project started in 2025, when I came back from BugBash 2025 and wanted to learn several things:

- how [FoundationDB's simulation framework](/posts/diving-into-foundationdb-simulation/) works,
- how TigerBeetle's simulation framework works,
- how Antithesis can guide a simulation.

So I did something classical, Claude, Codex and I built one from the ground up. LLMs wrote the code, and I still learned a lot by building that kind of software from scratch, which is the subject of [If the LLM Writes the Code, How Do We Still Learn?](/posts/how-do-we-still-learn/). It stayed a personal project for a while, and then something changed at Clever Cloud that gave Moonpool a boost.

## "Rewrite Clever Cloud in Rust, make no mistake"

Early 2026, Clever Cloud decided to rewrite every part of its software in Rust, to get rid of the legacy accumulated since the company was founded more than 15 years ago. The project is called **Axo**, and as [our 2026 recap](https://www.clever.cloud/blog/company/2026/12/04/whats-new-on-clever-cloud-2026/) puts it, it is the most important project of the year and also the least visible. Axo started serving part of our API this summer, then the entire legacy API, with the same endpoints, the same requests and the same responses, and only a handful of services are still left to migrate. Quentin Adam, our CEO, explained the reasoning [on Underscore_](https://www.clever.cloud/blog/company/2026/09/07/quentin-adam-on-underscore_-how-do-you-industrialize-ai-in-software-development/): the constraints of Rust and the precise feedback of its compiler make a very effective feedback loop for AI agents, and the value moves from writing code to specifications, architecture and testing.

Rewriting every part of a software is an opportunity to improve its testing, so we decided to use simulation to improve the quality of Axo, and it was a major success. LLMs love that [feedback loop](/posts/llms-for-engineering/#feedback-loops), and simulation found several bugs in our control plane and helped new parts of Clever Cloud to be more resilient.

Other parts of Clever Cloud started to use Moonpool, like [Sōzu](https://github.com/sozu-proxy/sozu) our load balancer, and [Magnetar](https://github.com/CleverCloud/magnetar), our new sans-I/O Pulsar client. At that point, Moonpool could not stay a hobby-grade project, even if its API is not stable yet and there is no backward-compatibility policy.

## Moonpool Providers

I really like the design of [turmoil](https://github.com/tokio-rs/turmoil) and [madsim](https://github.com/madsim-rs/madsim), and both are deterministic and seeded like Moonpool. They try to hide the simulation under the code that you already have: turmoil replaces `tokio::net` and madsim replaces tokio at build time, so existing Tokio code runs as it is, or almost. Moonpool takes the opposite bet, the code is written for the simulation from the start and collaborates with it.

That bet has a cost, because the software has to be written on top of **Providers**, six traits for time, tasks, network, randomness, storage and system counters, and code that bypasses them is not simulated. We were rewriting everything at Clever Cloud anyway, so the price was already paid. In exchange, each provider has two worlds:

| Provider | Production | Simulation |
|---|---|---|
| Time | the system clock | a clock that jumps to the next event |
| Task | Tokio tasks | one thread, order from the seed |
| Network | TCP sockets | connections in memory, with faults |
| Random | the system source | the seed |
| Storage | files | a disk in memory, with a crash model |
| System | CPU and disk counters | counters of the simulated machine |

The code between the two worlds is the same, and only the caller picks one:

```rust
fetch_with_retry(&TokioProviders::new(), 5).await;   // production
fetch_with_retry(ctx.providers(), 5).await;          // simulation
```

The [providers page](https://pierrez.github.io/moonpool/providers/) of the site shows the whole function.

You can write your own provider or any [fake](/posts/why-fakes-beat-mocks-and-testcontainers/). The traits also have local variants for `!Send` code, and the code written against those runs on tokio, on [compio](https://compio.rs/) and in the simulator.

## Injecting faults to discover unknown unknowns

Every I/O goes through a provider, so once you enable chaos on the network and on the storage, the simulated providers can fail in ways you did not know your code had to handle. This is where the unknown unknowns come from.

Do you know that on Linux, a retried `fsync` can return success for bytes that never reached the disk? PostgreSQL discovered it in 2018, it is called [fsyncgate](https://danluu.com/fsyncgate/), and the storage provider of Moonpool fails the same way.

Do you know that a TCP connection can stay silent for [more than 15 minutes](https://blog.cloudflare.com/when-tcp-sockets-refuse-to-die/) while both ends look alive? The network provider does that too, and a request without a timeout hangs as soon as a seed draws a black hole on its connection.

The simulator also partitions nodes, flips bits, corrupts data, fails syncs and reboots processes, with or without their disk, and the [full list](https://pierrez.github.io/moonpool/faults/) is on the site. With [**swarm testing**](https://www.youtube.com/watch?v=wzfC7Q-xNik), each seed switches off a random subset of these faults, because faults that are all enabled a little crowd each other out.

## Hinting the simulation

Because the code knows about the simulation, it can talk to it, and Moonpool has three macros for that. The first one comes straight from FoundationDB, where most bugs hide in error handlers, timeouts and retry loops, the code that only runs when something goes wrong. With [`buggify!`](https://transactional.blog/simulation/buggify), the code places a fault point on a path that normally succeeds:

```rust
let result = connection.send(message).await;
if result.is_ok() && buggify!() {
    // force the caller through its error handling
    return Err(Error::io("buggified send failure"));
}
```

The second one is `shard!`, where the code declares which replicas hold a shard and what it tolerates, and declares it again when the shard moves:

```rust
// three hosts hold the shard, it survives one host down and one copy lost
let hosts = vec![Replica::new("10.0.1.1"), Replica::new("10.0.1.2"), Replica::new("10.0.1.3")];
let r1 = Replication::tolerates(hosts, 1, 1);

shard!("journal/orders", current = r1.clone());      // stable
// r2 is the same thing on three other hosts
shard!("journal/orders", current = r1, next = r2);   // moving to other hosts
```

Once a shard is declared, the simulator keeps it alive and durable. A kill or a wipe that would go past what the shard tolerates is downgraded to a restart or a crash, so the faults drawn by the simulator never destroy more copies than the system is supposed to survive.

The third one is `hint!`, for the moments where the storage and the network have to stay synchronized. When a batch is synced to disk and its acknowledgements are not sent yet, the window is one await wide, and random reboots almost never land on it. The code knows where that window is, so it names it:

```rust
storage.sync().await?;
hint!("batch durable, not sent").await;
send(messages).await;
```

The code names a moment and never a fault. The simulator decides if the process is rebooted there, and a reboot at this point loses the unsynced bytes and the unsent messages at once. All three macros do nothing in production.

## Guiding the simulation

Imagine finishing a video game by pressing random buttons, where every death sends you back to the very beginning. The chances multiply and you never see the end, so nobody plays like that: you save after each hard part, and when you die you reload the save.

Moonpool does the same thing with a simulation. The example is a dungeon with 10 floors, where a player walks at random and needs the hidden key of each floor to go down. Finding a key is the equivalent of a save point, and the code says so with `assert_sometimes!`, an assertion that must be true at least once across all the seeds:

```rust
if Self::random_bool(KEY_FIND_P) {
    self.game.grant_key();
    assert_sometimes!(true, KEY_FOUND_MSGS[lvl]);
}
```

The first time such an assertion passes, and the dungeon has others than the keys, the explorer saves the game. To reload a save, it replays the same seed up to that point, then it switches to a new seed, which is the **reseed**. Each reload is a new **timeline** with the same past and a different future. Simplified, it looks like this:

```text
first seed
 ● finds the key of floor 1        <- assert_sometimes! passes: save 1
 ├─ reload save 1, new seed A      dies on floor 2
 ├─ reload save 1, new seed B      dies on floor 2
 └─ reload save 1, new seed C
     ● finds the key of floor 2    <- assert_sometimes! passes: save 2
     ├─ reload save 2, new seed D  dies on floor 3
     └─ reload save 2, new seed E  finds the key of floor 3, and so on
```

A save costs almost nothing, because every random decision of a run is a **draw** from the seed, and a save is only a seed and a number of draws for each reload on the way. This is a foolish baby version of what [Antithesis](https://antithesis.com/) does, so if you are interested in that, you should definitely try their product, or watch their early version [crushing Super Mario](https://antithesis.com/blog/sdtalk/).

The dungeon runs in your browser, with the real explorer compiled to wasm. Over 2,000 runs, new seeds alone never leave floor 1, and the explorer goes down to floor 5. How deep does your seed go? **[Pick a seed and watch the timelines grow](https://pierrez.github.io/moonpool/search/dungeon/)**.

## Paxos, a new hobby

Now that other people depend on Moonpool, it is not my hobby project anymore, so I needed a new one. In June 2026 I started [Paros](https://github.com/PierreZ/paros) to learn Paxos and to try to implement [Compartmentalized Paxos](https://mwhittaker.github.io/publications/compartmentalized_paxos.html) and a full service on top of it. I try to apply same recipe as Moonpool in 2025: pick something I want to understand, and build it from scratch with LLMs.

Paros is built on top of Moonpool, and building a journaling system on it means pushing Moonpool further, and 0.9 ships what Paros needed as four experimental crates. `moonpool-walk` is a seeded random walk over sans-I/O state machines: it delivers, drops, duplicates and reorders their messages straight from a seed, with no executor, no network and no clock. `moonpool-tla` checks the trace of a run against a TLA+ specification with TLC. `moonpool-rpc` is a typed RPC layer on top of the providers, and `moonpool-journal` is a journal built to tell a crash from a corruption. They are not the simulator, they are what I needed around it, and they will change.

<!--
LEFTOVERS FOR THE TWO SECTIONS ABOVE (already drafted)

- 2026-11-15, moonpool commit 8134be33: the README stops saying hobby-grade. It can be the
  fourth item of the quote list, or the last sentence of the Clever Cloud section.
- Nuance to say plainly somewhere early: the API is still unstable, there is no
  backward-compatibility policy.
- The Underscore_ article says every GitLab commit can go through simulation, with a report
  and an issue opened on failure. It fits in the paragraph about Axo and simulation.
- Only you can provide: how it felt to have a framework nobody else used.
-->

<!--
NOT PLACED IN THE CURRENT OUTLINE: OTHER PEOPLE'S CODE

Purpose: show what "useful to other people" means with evidence. The section above already
names Axo, Sozu and Magnetar, so this one does not introduce them again, it shows what they
do with moonpool.

Main ideas and evidence (all public):
- Sozu (https://github.com/sozu-proxy/sozu): moonpool became its only UDP simulator
  on 2026-06-29 (d3e93b76), then an H2 core simulation (#1485), swarm testing (#1306),
  backend selection (#1710), a simulation-sweep workflow.
- Magnetar (https://github.com/CleverCloud/magnetar), on moonpool since May 2026: a daily
  sweep files one issue per failing seed, and every PR replays known failing seeds
  (ADR-0047). "I can't repro is not a close reason."
- Florentin Dubois, upstream PRs to moonpool: #113 poll_write_vectored, #116 no-progress
  detector (Magnetar pinned a [patch] to that branch while waiting), #150 build on stable
  Rust without tokio_unstable (issue #151: "adoption barrier for stable-pinned consumers").
  This is the real sign that it is no longer a hobby: other people fix it for their needs.
- Other internal systems at Clever Cloud, in both the data plane and the control plane.
  One sentence, no names.

TODO (waiting on Florentin): one bug a moonpool seed actually found in Sozu or Magnetar,
and the mechanism it needed. Do NOT use Sozu #1630 (HPACK) or magnetar e93deee7 unless
confirmed: the commits say review and a differential test found them.

Only you can provide: the first time you saw moonpool find a bug in someone else's code.

Nuance: most users are colleagues. Say it, it is still other people's code and other
people's bugs.

Transition: what 0.9 ships.
-->

<!--
NOT PLACED IN THE CURRENT OUTLINE: WHAT 0.9 SHIPS

Purpose: the release, short. Not a changelog.

- 417 commits between the moonpool-v0.8.0 tag (2026-07-09) and moonpool-v0.9.0
  (2026-12-08), 12 crates marked as published in the README. Recount before publishing.
- Core: CPU and gray failures, correlated outages, aimed storage faults, hint!,
  moonpool-walk (seeded random walk over sans-I/O state machines, coverage-driven,
  requested by paros #1199, say "requested by my Paxos project").
- Experimental: moonpool-rpc, moonpool-journal, and the moonpool-tla prototype (check a
  run's trace against a TLA+ spec with TLC).
- Deleted: #540 removed JWT, load balancing, the IP allow list and the metric query layer
  because nothing used them, and #600 removed moonpool-hyper (hyper is not deterministic)
  and moonpool-calibrate.
- Link the book's "State of Moonpool" page for the rest.

Transition: moonpool-walk and hint! both came from the same user, and that user is you.
-->

<!--
ENDING

- If the Paxos section lands well, the ending can be only the invitation, attached to it.
- An invitation to try moonpool 0.9 and report what breaks, as a question.
- No summary of the post, no return to the 2025 quotes (the Paxos section already did the callback).
-->

---

Feel free to reach out with any questions or to share your experiences with deterministic simulation. You can find me on [Twitter](https://twitter.com/PierreZ), [Bluesky](https://bsky.app/profile/pierrezemb.fr) or through my [website](https://pierrezemb.fr).
