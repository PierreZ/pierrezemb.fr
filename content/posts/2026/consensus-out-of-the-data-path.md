+++
title = "Why Consensus Often Stays Out of the Data Path"
description = "2f+1 or f+1 is one choice with three bills: machines, latency and bandwidth."
date = 2026-12-08
path = "posts/consensus-out-of-the-data-path"
draft = true
[taxonomies]
tags = ["distributed-systems", "consensus", "database"]
+++

<!--
SKELETON ONLY: structure and key elements, the prose is Pierre's to write.
Working title. Other candidates: "2f+1 or f+1: What the Extra Machines Buy",
"Why Your Data Only Needs f+1 Copies". Rejected: "Data replication tradeoffs" (too close to Alex Miller).
The path/slug is provisional and follows the final title.
Headings below are scaffolding: turn them into claims or questions.
Before publishing: send the draft to Alex Miller.
-->

## Opening

- I had read the comparisons and the thread, and I still could not explain why it works:
  - Phil Eaton's question on X: consensus for the control plane, simpler replication for the data plane? (TODO: link, thread of 2024-10-06 with James Cowling and Murat Demirbas)
  - Adam Prout, "Categorizing How Distributed Databases Utilize Consensus Algorithms" (TODO: exact link, Medium, 2024-01-22)
  - Alex Miller, [Data Replication Design Spectrum](https://transactional.blog/blog/2024-data-replication-design-spectrum)
- **Thesis:** 2f+1 or f+1 is one choice with three bills: machines, latency and bandwidth.
- **Scope:** only strategies that never lose an acknowledged write. One sentence on why async replicas are out.

## The why

The part neither post explains. Keep it short, it sets up the widget.

- **f+1 is durability:** one copy must survive f crashes.
- **2f+1 is agreement:** a node cannot tell slow from dead, so it waits for n − f answers, and two such groups must overlap, which gives n > 2f.
- **Key element:** a quorum write only lands on f+1 machines anyway. The extra f buy the right to not know who is alive.
- **Key element:** f+1 machines cannot choose their own members, so with write-all the agreement has to live somewhere else.
- Credit the vocabulary: Adam's "consensus for metadata" and "consensus for data", Alex's failure masking and failure detection.

## The widget

- Placed right after the why, so the three sections below can each say "try this".
- One line under it: simulated model, not a benchmark, with the assumptions.

{{ replication_sim() }}

## The bill in machines

- **Quorum:** 2f+1 machines, reconfiguration included.
- **Write-all:** f+1 machines, plus an external service for reconfiguration.
- Storage follows the machines: 3 copies against 2 for one failure, 5 against 3 for two.
- **Key element:** the external service is a small quorum of its own. It holds a member list, not the data, and one service serves every group. With a thousand groups the difference is thousands of data machines against one small service.
- **Try this:** switch between 1 and 2 failures and read the "machines needed" box and the storage graph.

## The bill in latency

- **Quorum** waits for the fastest f of its 2f followers.
- **Fan-out** waits for the slowest of its f replicas.
- **Chain** adds up its f hops.
- **Key element:** slow answers. One slow replica is invisible to a quorum and sets the latency of both write-all shapes. This is what the extra f machines buy, shown without a single failure.
- With one failure to survive, fan-out and chain are the same thing: one hop to one replica.
- **Try this:** set slow answers to 0, then to 1% at 50 times slower. Then move the network from same rack to across regions and reroll the seed.

## The bill in bandwidth

- **Quorum:** the leader sends every write 2f times.
- **Fan-out:** the primary sends it f times.
- **Chain:** every node sends it once.
- **Key element:** the busiest node is the ceiling of the whole group, so this decides how much the group can write.
- **Try this:** pick large writes and compare the three lines at 2 failures.
- (TODO: once the widget links write size to latency, say what happens when the busiest node saturates.)

## Closing

| | Quorum | Write-all, fan-out | Write-all, chain |
| --- | --- | --- | --- |
| Machines for f failures | 2f+1 | f+1 | f+1 |
| Reconfiguration | included | external service | external service |
| A write waits for | the fastest f of 2f | the slowest of f | the sum of f hops |
| A slow replica | is ignored | slows every write | slows every write |
| Busiest node sends | 2f copies | f copies | 1 copy |

- One rule: 2f+1 is the price of not needing to know who is alive, and f+1 is enough if you are willing to find out.
- One honest sentence on what the widget does not show yet: failures, and the pause that write-all pays for each one.
- A question to the reader.

<!--
TO VERIFY BEFORE PUBLISHING (written from reasoning or memory during planning, not checked against a source):
- The cells of the closing table.
- "Scope the claim": leader-based consensus on the data path is the most common choice among databases (Alex Miller's survey), so "often" in the title is deliberate. Do not strengthen it to "mostly".
- Any Kafka, FoundationDB or chain replication detail that ends up in the prose.
- "f+1 machines cannot choose their own members" is the standard asynchronous consensus bound; Lamport's "Lower Bounds for Asynchronous Consensus" is the reference: https://lamport.azurewebsites.net/pubs/lower-bound.pdf

REFERENCES gathered during planning (link inline, no references section):
- Vertical Paxos and Primary-Backup Replication, PODC 2009: https://www.microsoft.com/en-us/research/publication/vertical-paxos-and-primary-backup-replication/
- Flexible Paxos, 2016: https://arxiv.org/abs/1608.06696
- Vertical Atomic Broadcast and Passive Replication, DISC 2024 (f+1 data replicas plus a 2f+1 configuration service, Kafka as example): https://drops.dagstuhl.de/storage/00lipics/lipics-vol319-disc2024/LIPIcs.DISC.2024.10/LIPIcs.DISC.2024.10.pdf
- Object Storage on CRAQ, USENIX ATC 2009: https://www.usenix.org/conference/usenix-09/object-storage-craq-high-throughput-chain-replication-read-mostly-workloads
- Scaling Replicated State Machines with Compartmentalization, VLDB 2021: https://arxiv.org/abs/2012.15762
- FoundationDB CACM (detects failures and reconfigures instead of masking with quorums, f+1 replicas): https://cacm.acm.org/?p=227399
- Scalable but Wasteful, HotStorage 2021 (not read): https://doi.org/10.1145/3465332.3470882
- Chain Replication, OSDI 2004 (not read, no link verified). Hermes, ASPLOS 2020 (not read, no link verified).
- Own post to link: /posts/foundationdb-architecture-through-compartmentalization/
-->

---

Feel free to reach out with any questions or to share your experiences with replication and consensus. You can find me on [Twitter](https://twitter.com/PierreZ), [Bluesky](https://bsky.app/profile/pierrezemb.fr) or through my [website](https://pierrezemb.fr).
