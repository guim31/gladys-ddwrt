# DD-WRT for Gladys Assistant

A [Gladys Assistant](https://gladysassistant.com) external integration for
routers and access points running [DD-WRT](https://dd-wrt.com): presence of
your devices at home, their Wi-Fi signal and IP address, the WAN link and its
rates, the uptime and the load of the router. Local only, read only.

> **Developed without the hardware: feedback welcome.** It is built and tested
> against status pages written the way the DD-WRT web server writes them (read
> in its source code), not against a real router. Please report what works and
> what does not in the [issues](https://github.com/guim31/gladys-ddwrt/issues).

Not affiliated with the DD-WRT project. DD-WRT is a trademark of its owner.

## Features

- **Router device**: uptime, system load, number of Wi-Fi clients, WAN link
  (connected or not), WAN download and upload rates.
- **One device per followed client**: presence (Wi-Fi clients by default; the
  ARP table and the DHCP leases as options), IP address, Wi-Fi signal (dBm).
  A departure delay keeps a sleeping phone at home.
- **Scene triggers**: followed device arrived, followed device left (for one
  device or any of them), unknown device connected, WAN link down, WAN link
  restored (with the outage length).
- **Dashboard widgets**: the router (every block can be hidden) and the
  devices at home, under their names in Gladys.
- **Test the connection** action, with a report in four languages.
- Four languages: English, French, German, Spanish.

## Requirements

- Gladys Assistant 5.1.0 or later.
- A router or access point on DD-WRT, reachable from Gladys, and the login of
  its web interface (HTTP basic authentication; HTTPS supported, self-signed
  certificate optional).

## Installation

In Gladys: **Integrations → Install from GitHub**, address
`https://github.com/guim31/gladys-ddwrt`. Then fill in the router address and
login, run **Test the connection**, and add the router and the devices to
follow from the **Discovery** tab. The full guide is in [docs/en.md](docs/en.md)
([fr](docs/fr.md), [de](docs/de.md), [es](docs/es.md)).

## How it works

The integration reads, at the chosen interval (10 s to 1 min), the pages the
DD-WRT web interface refreshes under **Status**:

| Page                       | Used for                                            |
| -------------------------- | --------------------------------------------------- |
| `Status_Lan.live.asp`      | router identity (LAN MAC), DHCP leases, ARP, uptime |
| `Status_Wireless.live.asp` | associated Wi-Fi clients and their signal           |
| `Status_Internet.live.asp` | WAN protocol and address (the link state)           |
| `Status_Bandwidth.asp`     | WAN interface name, once per session                |
| `fetchif.cgi?<ifname>`     | WAN byte counters (the rates)                       |

Each `.live.asp` page is a list of `{key::value}` pairs; the tables are flat
lists of quoted fields whose length changed across DD-WRT builds, so a record
is cut at each MAC address and read around it. Nothing is ever sent to
`apply.cgi`: the router is never changed.

## Development

```bash
npm install
npm test                 # node --test, against the fake Gladys of the SDK and a fake DD-WRT
npm run lint
npm run format:check
```

The fake router (`test/helpers/fakeDdwrt.js`) writes its pages with the format
strings of the DD-WRT web server; its contents (`test/fixtures/ddwrt/`) are
invented, with documentation addresses (RFC 5737) and locally administered
MAC addresses.

## Limits

- Read only: no reboot, no Wi-Fi switch, no blocking.
- One router per integration.
- The status pages are not an official API: a build whose format differs from
  the two covered (recent long format, older short format) may need a fix.
- Tomato, FreshTomato and other firmwares are not covered.

## Credits

- The page formats: the source code of [DD-WRT](https://svn.dd-wrt.com)
  (`httpd/visuals`, `kromo/dd-wrt/*.live.asp`; GPL-2.0, read for the formats,
  nothing copied).
- The Home Assistant [`ddwrt`](https://www.home-assistant.io/integrations/ddwrt)
  device tracker (Apache-2.0), for the approach (status pages, basic
  authentication, leases for the names).
- The cover shows the official DD-WRT logo (`images/dd-logo.png` of the DD-WRT
  web interface, as on [dd-wrt.com](https://dd-wrt.com)), a trademark of its
  owner.
- The structure of [guim31/gladys-openwrt](https://github.com/guim31/gladys-openwrt).

## License

[Apache-2.0](LICENSE)
