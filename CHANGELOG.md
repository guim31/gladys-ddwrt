# Changelog

All notable changes to this integration are documented in this file. The format
follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and the project
uses [semantic versioning](https://semver.org/).

Describe each change under `## [Unreleased]` as you make it. The Release
workflow moves that section under the version it ships, and the section becomes
the notes of the version's GitHub Release.

## [Unreleased]

## [1.0.0] - 2026-12-02

### Added

- DD-WRT routers and access points, read locally from the status pages of the
  web interface (HTTP basic authentication, HTTPS with an optional self-signed
  certificate). Read only.
- A router device: uptime, system load, Wi-Fi clients, WAN link, WAN download
  and upload rates (WAN interface read on the bandwidth page, or set by hand).
- One device per followed client: presence (Wi-Fi clients; ARP table and DHCP
  leases as options) with a departure delay, IP address, Wi-Fi signal.
- Scene triggers: followed device arrived, followed device left, unknown device
  connected, WAN link down, WAN link restored.
- Dashboard widgets: the router (each block can be hidden) and the devices at
  home.
- A "Test the connection" action with a report; failures shown in red.
- English, French, German and Spanish everywhere.

[Unreleased]: https://github.com/guim31/gladys-ddwrt/compare/v1.0.0...HEAD
[1.0.0]: https://github.com/guim31/gladys-ddwrt/releases/tag/v1.0.0
