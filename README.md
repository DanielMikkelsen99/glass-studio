<picture>
  <source media="(prefers-color-scheme: dark)" srcset="https://raw.githubusercontent.com/DanielMikkelsen99/glass-studio/main/images/logo-dark.png">
  <img src="https://raw.githubusercontent.com/DanielMikkelsen99/glass-studio/main/images/logo.png" alt="Glass Studio" height="96">
</picture>

# Glass Studio for Home Assistant

A glass theme for Home Assistant where every user picks their own background: choose one of ten built-in wallpapers made for glass, or upload your own photo. The glass adapts to the background, so text stays readable on light and dark images.

![Dashboard in dark mode](https://raw.githubusercontent.com/DanielMikkelsen99/glass-studio/main/images/dashboard-dark.png)
![Dashboard in light mode](https://raw.githubusercontent.com/DanielMikkelsen99/glass-studio/main/images/dashboard-light.png)

## Features

- **The Glass Studio theme**, with light and dark modes that follow your device. Cards, dialogs, bottom sheets and the header are frosted glass.
- **A Glass panel in the sidebar** where each user sets up their own look:
  - 10 built-in backgrounds: Aurora, Sunset, Ocean, Midnight, Ember, Forest, Graphite, Lavender, Fjord and Peach
  - **Upload your own image.** Large photos are scaled down to 2560 px in the browser before upload, and stored by Home Assistant's own image storage.
  - A separate background for light and dark mode, or the same one for both
  - Sliders for blur, glass density and colour boost, with a live preview
  - **Readability**: automatically darkens bright images in dark mode and lightens dark ones in light mode
  - **An accent colour taken from the background**, or the theme default, or one you pick
- **Finds dashboards that hide your background.** A view or dashboard with its own `background` setting covers the theme. The panel lists them, and an administrator can switch each one to the Glass background with one tap. The old background is saved, so **Undo** puts it back.
- **Per user**: settings are stored in your Home Assistant user profile and follow you to every device. A wall tablet can use its own user with its own background.
- **No dependencies.** Glass Studio draws the glass on its own layer behind each card, so drop-down menus inside cards stay aligned without [card-mod](https://github.com/thomasloven/lovelace-card-mod). If you use card-mod for your own styling, it keeps working: a card's own `card_mod` styles always win. [Bubble Card](https://github.com/Clooos/Bubble-Card) is styled too.

![The Glass panel](https://raw.githubusercontent.com/DanielMikkelsen99/glass-studio/main/images/panel.png)

## Installation

### HACS

[![Open your Home Assistant instance and open this repository in the Home Assistant Community Store.](https://my.home-assistant.io/badges/hacs_repository.svg)](https://my.home-assistant.io/redirect/hacs_repository/?owner=DanielMikkelsen99&repository=glass-studio&category=integration)

Or by hand:

1. HACS → ⋮ → **Custom repositories** → add `https://github.com/DanielMikkelsen99/glass-studio`, category **Integration**.
2. Install **Glass Studio** and restart Home Assistant.
3. **Settings → Devices & services → Add integration → Glass Studio**.
4. Open **Glass** in the sidebar. If you are not on the Glass Studio theme yet, the panel offers to switch to it. You can also set it as the default under **Settings → Profile** or with the `frontend.set_theme` action.

### Manual

Copy `custom_components/glass_studio` to `<config>/custom_components/`, restart, and follow step 3.

The integration installs the theme in `<config>/themes/glass_studio/`. Your `configuration.yaml` needs the usual themes folder, which HACS setups already have:

```yaml
frontend:
  themes: !include_dir_merge_named themes
```

## How it works

The integration serves `glass-studio.js` on every page. The script reads the signed-in user's settings (`frontend/get_user_data`, key `glass_studio`), checks how bright the chosen image is and which colour dominates it, and writes CSS variables (`--gs-background`, `--gs-blur`, `--gs-tint`, `--gs-saturate`, `--gs-accent`) that the theme uses. Change something on your phone and your other open devices update straight away.

Uploaded images go through `/api/image/upload` and are served from `/api/image/serve/<id>/original`. Removing one in the panel deletes it from Home Assistant as well.

Removing the integration removes the theme files again. Uploaded images stay until you delete them in the panel.

## Dansk

Glass Studio er et glass-tema til Home Assistant, hvor hver bruger vælger sin egen baggrund: en af ti indbyggede eller sit eget billede. Installér via HACS som beskrevet ovenfor, tilføj integrationen, og åbn **Glass** i sidebaren. Panelet er på dansk, når din Home Assistant-profil er sat til dansk.

## License

MIT
