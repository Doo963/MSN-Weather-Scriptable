# MSN Weather · Scriptable

[简体中文](README.md) · [Installation](docs/INSTALL.md) · [Changelog](CHANGELOG.md) · [Privacy and third-party terms](docs/PRIVACY-AND-TERMS.md)

An independent Chinese-language weather widget and interactive detail view for iPhone, built with Scriptable. No custom server is required. Current version: **v3.2.4** (public release candidate).

## What it does

- Small, medium and large widgets. GPS, place names and coordinate parameters.
- MSN weather only: Celsius temperatures, hourly and ten-day forecasts, available nowcast, metrics and warnings.
- Previous 24 hours: provider-supplied history and locally collected weather readings. Missing values remain missing; rainfall probability is never converted to measured rainfall.
- Favorite cities, sorting, swipe navigation, day/night appearance and optional weather animation.
- Cache-first detail page, automatic refresh checks, 60-second request reuse, manual refresh and a 20 MB weather-cache target.
- Official MSN maps open in Safari.

## Installation

Install [Scriptable](https://scriptable.app/), create a script named MSN-Weather, paste [MSN-Weather.js](MSN-Weather.js), run once, then assign it to a home-screen Scriptable widget. Leave Parameter blank for GPS, use a city name or coordinates, or use `place=Beijing;view=rain`. `fixed` uses public example coordinates in Beijing. See [installation instructions](docs/INSTALL.md).

iOS controls widget scheduling. Fifteen minutes is a suggested refresh interval, not a guarantee. Automatic GitHub updates are not implemented.

## Public release differences

The distributed script and archived source snapshots have a generic fallback city instead of the original personal default. The public Nominatim service is disabled by default; the adapter is retained for appropriately authorized deployments. Use coordinates if MSN cannot resolve a place.

## Offline development

Run `npm test` with Node.js 22+. No npm dependencies. Synthetic fixtures and mocked Scriptable/DOM APIs exercise parsing, cache ordering, historical samples, widget rendering, navigation, animation and timing. Tests do not access service endpoints. Physical iPhone testing and energy consumption measurements remain outstanding.

## Rights and service limitations

This is an unofficial, independent project, not affiliated with Microsoft, MSN, Apple or Scriptable. The MSN website integration may change without notice. Third-party weather data, maps, trademarks and content are excluded from the proposed MIT license. Users must comply with applicable terms and permissions; no service-access license is granted. For general informational use only. See [LICENSE](LICENSE) and [privacy/terms](docs/PRIVACY-AND-TERMS.md).
