+++
title = "Moonpool 0.9: my Rust simulation framework is no longer hobby-grade"
description = "Moonpool, my deterministic simulation testing framework for Rust, reaches 0.9 with teams at Clever Cloud depending on it."
date = 2026-12-10
path = "posts/moonpool-0-9"
[taxonomies]
tags = ["moonpool", "rust", "simulation", "deterministic", "testing", "distributed-systems", "personal"]
[extra]
slot = 57
+++

[Moonpool](https://pierrez.github.io/moonpool/), my deterministic simulation testing framework for Rust, is now at 0.9.0, and I am very happy about this release because other people depend on it now. I have been teasing Moonpool on this blog for more than a year:

- September 2025, in [Testing: prevention vs discovery](/posts/testing-prevention-vs-discovery/): "Moonpool is definitely hobby-grade"
- December 2025, in [my 2025 year in review](/posts/2025-year-in-review/): "Maybe it becomes something others can use. Maybe it stays a hobby project."
- May 2026, in [my BugBash 2026 retrospective](/posts/bugbash-2026/): "my own hobby-grade DST framework in Rust"

If you are new to **deterministic simulation testing** (DST), the idea is to run a whole distributed system inside a single thread, where the simulator owns the time, the network, the disks and the randomness. Everything comes from one seed, so a failing run can be replayed exactly, and thousands of seeds discover the **unknown unknowns**, the combinations of faults and timings that nobody thought about. I wrote more about it in [What if we embraced simulation-driven development?](/posts/simulation-driven-development/) and in [So, You Want to Learn More About Deterministic Simulation Testing?](/posts/learn-about-dst/), and the rest is under the [simulation tag](/tags/simulation/).

The project started in 2025, when I came back from BugBash 2025 and wanted to learn several things:

- how [FoundationDB's simulation framework](/posts/diving-into-foundationdb-simulation/) works,
- how TigerBeetle's simulation framework works,
- how Antithesis can guide a simulation.

So I did something classic: Claude, Codex and I built one from the ground up. LLMs wrote the code, and [I still learned a lot](/posts/how-do-we-still-learn/) by building that kind of software from scratch. The name comes from the moonpool of the game Subnautica, the safe place of your base where you dock your vehicles. It stayed a personal project until Clever Cloud started its rewrite.

## "Rewrite Clever Cloud in Rust, make no mistake"

Early 2026, Clever Cloud decided to rewrite every part of its software in Rust. The project is called **Axo**, and as [our 2026 recap](https://www.clever.cloud/blog/company/2026/12/04/whats-new-on-clever-cloud-2026/) says, it now serves the entire legacy API with the same endpoints, and only a handful of services are still left to migrate. Quentin Adam, our CEO, explained the reasoning [on Underscore_](https://www.clever.cloud/blog/company/2026/09/07/quentin-adam-on-underscore_-how-do-you-industrialize-ai-in-software-development/): the Rust compiler is a very effective feedback loop for AI agents.

Rewriting everything is an opportunity to improve the testing, so we decided to use simulation for Axo, and it was a major success. A simulator is another [feedback loop](/posts/llms-for-engineering/#feedback-loops) that LLMs love, and it found several bugs in our control plane.

Other parts of Clever Cloud started to use Moonpool, like [Sōzu](https://github.com/sozu-proxy/sozu), our load balancer, and [Magnetar](https://github.com/CleverCloud/magnetar), our new sans-I/O Pulsar client. At that point, Moonpool could not stay a hobby-grade project, even if its API is not stable yet and there is no backward-compatibility policy.

## Moonpool Providers

Moonpool is not the only simulation framework in Rust. I really like the design of [turmoil](https://github.com/tokio-rs/turmoil) and [madsim](https://github.com/madsim-rs/madsim), and they are more production-ready than Moonpool. They try to hide the simulation under the code that you already have: turmoil is deeply integrated with tokio and madsim replaces tokio at build time, so existing Tokio code runs as it is, or almost. To make it work, madsim even [overrides the `getrandom` function of libc](https://github.com/madsim-rs/madsim/blob/519950efb4711464f300ed7edf2967ed62d5f502/madsim/src/sim/rand.rs#L195-L260), so the randomness used by your dependencies also comes from the seed.

Moonpool takes the opposite bet, the code is written for the simulation from the start and collaborates with it. Joran Dirk Greef, the CEO of TigerBeetle, [wrote this week](https://x.com/jorandirkgreef/status/2130611014882484227) that DST is a pattern, and that it gets easy once you realize that software should be logical. I think a framework can help you structure your code that way, and this is what Moonpool's six **Providers** are for. Moonpool's bet has a cost, because the software has to be written on top of them, and code that bypasses them is not simulated. We were rewriting everything at Clever Cloud anyway, so the price was already paid. In exchange, each provider has two worlds:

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
// generic over the Providers, never over Tokio
async fn fetch_with_retry<P: Providers>(
    providers: &P,
    max_attempts: u32,
) -> Result<u32, String> {
    // ...
}

fetch_with_retry(&TokioProviders::new(), 5).await;   // production
fetch_with_retry(ctx.providers(), 5).await;          // simulation
```

You can write your own provider or any [fake](/posts/why-fakes-beat-mocks-and-testcontainers/), and this is mostly what we do at Clever Cloud: the rewrite was the occasion to put our own Providers and our own fakes everywhere. The traits also have local variants for `!Send` code, and the code written against those runs on tokio, on [compio](https://compio.rs/) and in the simulator.

There is a nice side effect. The simulated providers are fully in memory, with no syscall behind them, so almost any distributed system written on the Providers compiles to wasm and runs in the browser. This is how the [Moonpool website](https://pierrez.github.io/moonpool/) runs real simulations inside its pages.

## Injecting faults to discover unknown unknowns

Every I/O goes through a provider, so with chaos enabled, the simulated providers can fail in ways you did not know your code had to handle.

Did you know that on Linux:

* a retried `fsync` can succeed even though the bytes never reached the disk, as PostgreSQL discovered in 2018 with [fsyncgate](https://danluu.com/fsyncgate/),

* a TCP connection can stay silent for [more than 15 minutes](https://blog.cloudflare.com/when-tcp-sockets-refuse-to-die/) while both ends still look alive?

Both are faults of the simulated `StorageProvider` and `NetworkProvider`, and a request without a timeout hangs as soon as a seed draws a black hole on its connection. The simulator also partitions nodes, flips bits, corrupts data and reboots processes, and the [full list](https://pierrez.github.io/moonpool/faults/) is on the site. With [**swarm testing**](https://www.youtube.com/watch?v=wzfC7Q-xNik), each seed switches off a random subset of these faults, because when every fault is enabled at the same time, one fault hides the bugs of another. A partition that keeps cutting a connection never lets it stay slow long enough to show a bug.

## Talking to the simulator

Because the code knows about the simulation, it can talk to it, and Moonpool has several macros for that. Three of them guide the faults that the simulator injects, and a fourth one, in the next section, helps it explore seeds. All four do nothing in production. The first one comes straight from FoundationDB, where most bugs hide in the code that only runs when something goes wrong. With [`buggify!`](https://transactional.blog/simulation/buggify), the code places a fault point on a path that normally succeeds:

```rust
let result = connection.send(message).await;
if result.is_ok() && buggify!() {
    // force the caller through its error handling
    return Err(Error::io("buggified send failure"));
}
```

The second one is `shard!`, and it comes from the [Jepsen analysis of TigerBeetle 0.16.11](https://jepsen.io/analyses/tigerbeetle-0.16.11), where the disk of every replica is corrupted but never the same chunk on all of them, a pattern Jepsen calls **helical** faults. A simulator that wipes every copy of a shard only finds a data loss that no system could avoid, so the code declares which hosts hold a shard and what it tolerates:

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

The hint does not say which fault to inject, the simulator decides if something goes wrong there, and with which fault among the ones the seed enabled.

## Guiding the simulation

Imagine finishing a video game by pressing random buttons, where every death sends you back to the very beginning. You never see the end, so nobody plays like that: you save after each hard part, and when you die you reload the save.

Moonpool does the same thing with a simulation. The example is a dungeon with 10 floors, where a player walks at random and needs the hidden key of each floor to go down. Finding a key is the equivalent of a save point, and the code says so with the fourth macro, `assert_sometimes!`, an assertion that must be true at least once across all the seeds:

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

For now, the saves only come from the assertions written by hand in the code. Moonpool also measures code coverage, but it only uses it to know when to stop trying new seeds, when they no longer reach new code. The next experiment is to make reaching new code a save point too.

The explorer is a foolish baby version of what [Antithesis](https://antithesis.com/) does, so if you are interested in that, you should definitely try their product, or watch their early version [crushing Super Mario](https://antithesis.com/blog/sdtalk/).

## Paxos, a new hobby

Now that other people depend on Moonpool, it is not my hobby project anymore, so I needed a new one. In June 2026 I started [Paros](https://pierrez.github.io/paros/) to learn Paxos and to try to implement [Compartmentalized Paxos](https://mwhittaker.github.io/publications/compartmentalized_paxos.html) and a full service on top of it. I try to apply the same recipe as Moonpool in 2025: pick something I want to understand, and build it from scratch with LLMs.

Paros is built on top of Moonpool, and building a consensus system and its journal on it means pushing Moonpool further, so 0.9 ships what Paros needed as three experimental crates. `moonpool-tla` checks the trace of a run against a TLA+ specification, and `moonpool-rpc` is a backport of FoundationDB's RPC. `moonpool-journal` is an attempt to implement CLSTORE from the [Protocol-Aware Recovery paper](https://www.usenix.org/conference/fast18/presentation/alagappan) (FAST 2018), the paper that TigerBeetle uses to recover from a corrupted log. I am curious to see where Paros will lead me.

In the meantime, you are very welcome to try Moonpool on a side project or on a new service, and to tell me what breaks.

---

Feel free to reach out with any questions or to share your experiences with deterministic simulation. You can find me on [Twitter](https://twitter.com/PierreZ), [Bluesky](https://bsky.app/profile/pierrezemb.fr) or through my [website](https://pierrezemb.fr).
