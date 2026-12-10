---
# Sources: html/Work/mordhaumod.html:68-70, :77-85, :109-118, :126-135, :144-156, :163; index.html:517-519
title: Hardpoint Game Mode
summary: "A freelance Unreal Engine 4 game mode commissioned by Mordhau's competitive community: a capture point that moves on a timer. Open-sourced and used in tournaments and leagues."
tldr: "Mordhau's competitive community hired me to build a new game mode for the sword-fighting game. Teams fight to hold a capture point that keeps moving around the map, and holding it scores points. I released the code as open source, and the community used it in tournaments and leagues."
role: Freelance developer
year: 2021
group: software
featured: true
order: 6
capabilities: [engines-systems, engineering-practice]
stack: [Unreal Engine 4, Server & client replication, Test-driven development, Iterative design]
highlights:
  - Built a point that moves around the map on a timer; holding it earns points, and the first team to 150 wins.
  - Open-sourced on GitHub and used in the community's tournaments and leagues; content creators built maps around the mode.
  - Implemented server and client replication in Unreal Engine 4, with test-driven development and iterative design.
  - Designed a proof-of-concept map, beyond the client's request for the mode alone.
  - Communicated with the client and weighed unfiltered community feedback — when to incorporate it and when to dismiss it.
cover: ./cover.webp
coverAlt: Proof-of-concept Hardpoint map of dark stone blocks and stairs around a glowing yellow grid that marks the point.
media:
  - kind: image
    src: ./capture-zone-corridor.webp
    pair: moving-point
    alt: Low view across a glowing yellow floor grid toward armored knights fighting at the end of a stone corridor.
    wide: true
  - kind: image
    src: ./capture-zone-melee.webp
    pair: proof-of-concept-map
    alt: Knights fighting on and around a blue-lit floor grid in a blocky stone arena, with fallen fighters and dropped weapons.
    wide: true
  - kind: youtube
    id: 'EdJRI_kEXt8'
    title: Hardpoint game mode gameplay
legacyPaths: [html/Work/mordhaumod.html]
---

## Problem

Mordhau's developers were a small team with limited resources, so the game's competitive community hired me to build a Hardpoint game mode.

## Approach

I built the mode in Unreal Engine 4 with server and client replication, using test-driven development and iterative design, and handled communication with the client.

## What I built

<div data-pair="moving-point" data-side="left">

### Moving point

A single point moves around the map on a timer. Once a team occupies it, it awards points to that team's players and to the team as a whole. The first team to 150 points wins.

</div>

<div data-pair="proof-of-concept-map" data-side="right">

### Proof-of-concept map

The client asked me to make only the mode itself; the map in these images is a proof-of-concept map I designed beyond that scope.

</div>

## Outcome & lessons

My source code was open-sourced on GitHub and used in the community's tournaments and leagues, and content creators built various maps around the mode. It also gave me practice with unfiltered community feedback: when to incorporate it and when to dismiss it.
