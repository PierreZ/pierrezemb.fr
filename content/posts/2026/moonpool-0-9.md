+++
title = "Moonpool 0.9: my Rust simulation framework is no longer hobby-grade"
description = "Moonpool, my deterministic simulation testing framework for Rust, reaches 0.9 with teams at Clever Cloud depending on it."
date = 2026-12-09
path = "posts/moonpool-0-9"
draft = true
[taxonomies]
tags = ["moonpool", "rust", "simulation", "deterministic", "testing", "distributed-systems", "personal"]
+++

[Moonpool](https://pierrez.github.io/moonpool/), my deterministic simulation testing framework for Rust, is now in 0.9.0, and I am very happy about this release because other people depend on it now. I have been teasing Moonpool on this blog for more than a year:

- September 2025, in [Testing: prevention vs discovery](/posts/testing-prevention-vs-discovery/): "Moonpool is definitely hobby-grade"
- December 2025, in [my 2025 year in review](/posts/2025-year-in-review/): "Maybe it becomes something others can use. Maybe it stays a hobby project."
- May 2026, in [my BugBash 2026 retrospective](/posts/bugbash-2026/): "my own hobby-grade DST framework in Rust"

If you are new to **deterministic simulation testing** (DST), the idea is to run a whole distributed system inside a single thread, where the simulator owns the time, the network, the disks and the randomness. Everything comes from one seed, so a failing run can be replayed exactly, and thousands of seeds discover the **unknown unknowns**, the combinations of faults and timings that nobody thought about. I wrote more about it in [What if we embraced simulation-driven development?](/posts/simulation-driven-development/) and in [So, You Want to Learn More About Deterministic Simulation Testing?](/posts/learn-about-dst/), and the rest is under the [simulation tag](/tags/simulation/).

The project started in 2025, when I came back from BugBash 2025 and wanted to learn several things:

- how [FoundationDB's simulation framework](/posts/diving-into-foundationdb-simulation/) works,
- how TigerBeetle's simulation framework works,
- how Antithesis can guide a simulation.

So I did something classical: Claude, Codex and I built one from the ground up. LLMs wrote the code, and [I still learned a lot](/posts/how-do-we-still-learn/) by building that kind of software from scratch. The name comes from the moonpool of the game Subnautica, the safe place of your base where you dock your vehicles. It stayed a personal project for a while, and then something changed at Clever Cloud that gave Moonpool a boost.

## "Rewrite Clever Cloud in Rust, make no mistake"

Early 2026, Clever Cloud decided to rewrite every part of its software in Rust. The project is called **Axo**, and as [our 2026 recap](https://www.clever.cloud/blog/company/2026/12/04/whats-new-on-clever-cloud-2026/) says, it now serves the entire legacy API with the same endpoints, and only a handful of services are still left to migrate. Quentin Adam, our CEO, explained the reasoning [on Underscore_](https://www.clever.cloud/blog/company/2026/09/07/quentin-adam-on-underscore_-how-do-you-industrialize-ai-in-software-development/): the compiler of Rust is a very effective feedback loop for AI agents.

Rewriting every part of a software is an opportunity to improve its testing, so we decided to use simulation for Axo, and it was a major success. A simulator is another [feedback loop](/posts/llms-for-engineering/#feedback-loops) that LLMs love, and it found several bugs in our control plane.

Other parts of Clever Cloud started to use Moonpool, like [Sōzu](https://github.com/sozu-proxy/sozu), our load balancer, and [Magnetar](https://github.com/CleverCloud/magnetar), our new sans-I/O Pulsar client. At that point, Moonpool could not stay a hobby-grade project, even if its API is not stable yet and there is no backward-compatibility policy.

## Moonpool Providers

I really like the design of [turmoil](https://github.com/tokio-rs/turmoil) and [madsim](https://github.com/madsim-rs/madsim), and they are more production-ready than Moonpool. They try to hide the simulation under the code that you already have: turmoil replaces `tokio::net` and madsim replaces tokio at build time, so existing Tokio code runs as it is, or almost. Moonpool takes the opposite bet, the code is written for the simulation from the start and collaborates with it.

That bet has a cost, because the software has to be written on top of six **Providers**, and code that bypasses them is not simulated. We were rewriting everything at Clever Cloud anyway, so the price was already paid. In exchange, each provider has two worlds:

| Provider | Production | Simulation |
|---|---|---|
| Time | the system clock | a clock that jumps to the next event |
| Task | Tokio tasks | one thread, order from the seed |
| Network | TCP sockets | connections in memory, with faults |
| Random | the system source | the seed |
| Storage | files | a disk in memory, with a crash model |
| System | CPU and disk counters | counters of the simulated machine |

The code between the two worlds is the same, here a [function that retries with a delay](https://pierrez.github.io/moonpool/providers/), and only the caller picks one:

```rust
fetch_with_retry(&TokioProviders::new(), 5).await;   // production
fetch_with_retry(ctx.providers(), 5).await;          // simulation
```

You can write your own provider or any [fake](/posts/why-fakes-beat-mocks-and-testcontainers/), and this is mostly what we do at Clever Cloud: the rewrite was the occasion to put our own Providers and our own fakes everywhere. The traits also have local variants for `!Send` code, and the code written against those runs on tokio, on [compio](https://compio.rs/) and in the simulator.

There is a nice side effect. The simulated providers are fully in memory, with no syscall behind them, so almost any distributed system written on the Providers compiles to wasm and runs in the browser. This is how the [Moonpool website](https://pierrez.github.io/moonpool/) runs real simulations inside its pages.

## Injecting faults to discover unknown unknowns

Every I/O goes through a provider, so with chaos enabled, the simulated providers can fail in ways you did not know your code had to handle.

Did you know that on Linux, a retried `fsync` can return success for bytes that never reached the disk? PostgreSQL discovered it in 2018, it is called [fsyncgate](https://danluu.com/fsyncgate/), and the storage provider of Moonpool fails the same way. Most of its fault model comes from TigerBeetle's storage simulator, with torn writes, misdirected writes and corrupted sectors.

Did you know that a TCP connection can stay silent for [more than 15 minutes](https://blog.cloudflare.com/when-tcp-sockets-refuse-to-die/) while both ends look alive? The network provider does that too, and a request without a timeout hangs as soon as a seed draws a black hole on its connection.

The simulator also partitions nodes, flips bits, corrupts data and reboots processes, and the [full list](https://pierrez.github.io/moonpool/faults/) is on the site. With [**swarm testing**](https://www.youtube.com/watch?v=wzfC7Q-xNik), each seed switches off a random subset of these faults, because when every fault is enabled at the same time, one fault hides the bugs of another. A partition that keeps cutting a connection never lets it stay slow long enough to show a bug.

## Talking to the simulator

Because the code knows about the simulation, it can talk to it, and Moonpool has several macros for that, from guiding the faults to guiding the exploration of seeds. Three of them guide the faults. The first one comes straight from FoundationDB, where most bugs hide in the code that only runs when something goes wrong. With [`buggify!`](https://transactional.blog/simulation/buggify), the code places a fault point on a path that normally succeeds:

```rust
let result = connection.send(message).await;
if result.is_ok() && buggify!() {
    // force the caller through its error handling
    return Err(Error::io("buggified send failure"));
}
```

The second one is `shard!`, where the code declares which hosts hold a shard and what it tolerates:

```rust
let hosts = vec![
    Replica::new("10.0.1.1"),
    Replica::new("10.0.1.2"),
    Replica::new("10.0.1.3"),
];
// availability: the shard still answers with one host down
let max_down = 1;
// durability: the data survives one copy lost
let max_lost = 1;

let replication = Replication::tolerates(hosts, max_down, max_lost);
shard!("journal/orders", current = replication);
```

A kill or a wipe that would go past what the shard tolerates is downgraded to a restart or a crash, so the faults drawn by the simulator never destroy more copies than the system is supposed to survive.

The third one is `hint!`. Instead of blindly rebooting processes and hoping one reboot lands on the moment where it hurts, the code can hint the simulator about that moment. Here the batch is synced to disk but its messages are not sent yet, so a crash right there leaves the peers not knowing what this process holds, and that window is only one await wide:

```rust
storage.sync().await?;
hint!("batch durable, not sent").await;
send(messages).await;
```

The code names a moment and never a fault. The simulator decides if something goes wrong there, and which fault, picked from the ones the seed enabled. All three macros do nothing in production.

## Guiding the simulation

Imagine finishing a video game by pressing random buttons, where every death sends you back to the very beginning. You never see the end, so nobody plays like that: you save after each hard part, and when you die you reload the save.

Moonpool does the same thing with a simulation, and this time the code guides the explorer of seeds and not the faults. The example is a dungeon with 10 floors, where a player walks at random and needs the hidden key of each floor to go down. Finding a key is the equivalent of a save point, and the code says so with `assert_sometimes!`, an assertion that must be true at least once across all the seeds:

```rust
// on the key tile, the player finds the key 2 times in 100
if self.game.on_key_tile() && Self::random_bool(0.02) {
    self.game.grant_key();
    let message = format!("key found on floor {floor}");
    assert_sometimes!(self.game.has_key(), message);
}
```

The first time such an assertion passes, Moonpool's explorer saves the game. To reload a save, it replays the same seed up to that point, then it **reseeds**. Each reload is a new **timeline** with the same past and a different future. Simplified, it looks like this:

```text
first seed
 ● finds the key of floor 1        <- assert_sometimes! passes: save 1
 ├─ reload save 1, new seed A      dies on floor 2
 └─ reload save 1, new seed B
     ● finds the key of floor 2    <- assert_sometimes! passes: save 2
     ├─ reload save 2, new seed C  dies on floor 3
     └─ reload save 2, new seed D  finds the key of floor 3, and so on
```

This only works because the simulation is deterministic: replaying the same seed always gives the same run, so a save is nothing more than a seed and a position in it.

The dungeon runs in your browser. Over 2,000 runs, new seeds alone never leave floor 1, and the explorer goes down to floor 5. How deep does your seed go? **[Pick a seed and watch the timelines grow](https://pierrez.github.io/moonpool/search/dungeon/)**.

For now, the saves only come from the assertions written by hand in the code. Moonpool also measures code coverage, but it only uses it to know when to stop trying new seeds, when they no longer reach new code. I am looking forward to seeing if reaching new code can become a save point too.

This is a foolish baby version of what [Antithesis](https://antithesis.com/) does, so if you are interested in that, you should definitely try their product, or watch their early version [crushing Super Mario](https://antithesis.com/blog/sdtalk/).

## Paxos, a new hobby

Now that other people depend on Moonpool, it is not my hobby project anymore, so I needed a new one. In June 2026 I started [Paros](https://pierrez.github.io/paros/) to learn Paxos and to try to implement [Compartmentalized Paxos](https://mwhittaker.github.io/publications/compartmentalized_paxos.html) and a full service on top of it. I try to apply the same recipe as Moonpool in 2025: pick something I want to understand, and build it from scratch with LLMs.

Paros is built on top of Moonpool, and building a consensus system and its journal on it means pushing Moonpool further, so 0.9 ships what Paros needed as experimental crates: `moonpool-tla` to check the trace of a run against a TLA+ specification, `moonpool-rpc` as a backport of FoundationDB's RPC, and `moonpool-journal` as an attempt to implement CLSTORE from the [Protocol-Aware Recovery paper](https://www.usenix.org/conference/fast18/presentation/alagappan) (FAST 2018), the paper that TigerBeetle built its storage on.

I am looking forward to seeing where Paros will lead me, because I am genuinely impressed by where Moonpool has taken me, both in terms of software correctness and of knowledge.

You are very welcome to try Moonpool somewhere, on a side project or on a new service, and to tell me what breaks.

---

Feel free to reach out with any questions or to share your experiences with deterministic simulation. You can find me on [Twitter](https://twitter.com/PierreZ), [Bluesky](https://bsky.app/profile/pierrezemb.fr) or through my [website](https://pierrezemb.fr).
