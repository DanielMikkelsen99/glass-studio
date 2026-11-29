"""Glass Studio: a glass theme for Home Assistant with per-user backgrounds."""

from __future__ import annotations

import hashlib
import logging
import shutil
from pathlib import Path

from homeassistant.components import panel_custom
from homeassistant.components.frontend import (
    add_extra_js_url,
    async_remove_panel,
    remove_extra_js_url,
)
from homeassistant.components.http import StaticPathConfig
from homeassistant.components.persistent_notification import async_create
from homeassistant.config_entries import ConfigEntry
from homeassistant.core import HomeAssistant

from .const import (
    DOMAIN,
    JS_FILE,
    PANEL_COMPONENT,
    PANEL_ICON,
    PANEL_TITLE,
    PANEL_URL_PATH,
    THEME_DIR,
    THEME_FILE,
    URL_BASE,
    VERSION,
)

_LOGGER = logging.getLogger(__name__)
HERE = Path(__file__).parent
DATA_STATIC = f"{DOMAIN}_static_registered"


def _file_hash() -> str:
    return hashlib.sha1((HERE / "www" / JS_FILE).read_bytes()).hexdigest()[:8]


_HASH = _file_hash()


def _js_url() -> str:
    # The content hash busts browser caches even when files change between releases.
    return f"{URL_BASE}/{JS_FILE}?v={VERSION}-{_HASH}"


def _install_theme(config_dir: str) -> bool:
    """Copy the bundled theme into <config>/themes. Returns True if themes/ already existed."""
    themes = Path(config_dir) / "themes"
    existed = themes.is_dir()
    target = themes / THEME_DIR
    target.mkdir(parents=True, exist_ok=True)
    shutil.copyfile(HERE / "themes" / THEME_FILE, target / THEME_FILE)
    return existed


async def async_setup_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Set up Glass Studio from a config entry."""
    if not hass.data.get(DATA_STATIC):
        await hass.http.async_register_static_paths(
            [StaticPathConfig(URL_BASE, str(HERE / "www"), True)]
        )
        hass.data[DATA_STATIC] = True

    # Loaded on every frontend page, so the background follows the user everywhere.
    add_extra_js_url(hass, _js_url())

    await panel_custom.async_register_panel(
        hass,
        frontend_url_path=PANEL_URL_PATH,
        webcomponent_name=PANEL_COMPONENT,
        sidebar_title=PANEL_TITLE,
        sidebar_icon=PANEL_ICON,
        module_url=_js_url(),
        require_admin=False,
        config={"version": VERSION},
    )

    themes_existed = await hass.async_add_executor_job(_install_theme, hass.config.config_dir)
    if hass.services.has_service("frontend", "reload_themes"):
        await hass.services.async_call("frontend", "reload_themes", blocking=True)
    if not themes_existed:
        async_create(
            hass,
            (
                "Glass Studio installed its theme in `themes/glass_studio/`, but this "
                "installation had no themes folder yet. Add this to `configuration.yaml` "
                "and restart:\n\n```yaml\nfrontend:\n  themes: !include_dir_merge_named themes\n```"
            ),
            title="Glass Studio",
            notification_id=f"{DOMAIN}_themes_folder",
        )
    _LOGGER.debug("Glass Studio %s set up", VERSION)
    return True


async def async_unload_entry(hass: HomeAssistant, entry: ConfigEntry) -> bool:
    """Unload Glass Studio."""
    remove_extra_js_url(hass, _js_url())
    async_remove_panel(hass, PANEL_URL_PATH)
    return True


async def async_remove_entry(hass: HomeAssistant, entry: ConfigEntry) -> None:
    """Remove the installed theme when the integration is deleted."""

    def _remove() -> None:
        shutil.rmtree(Path(hass.config.config_dir) / "themes" / THEME_DIR, ignore_errors=True)

    await hass.async_add_executor_job(_remove)
    if hass.services.has_service("frontend", "reload_themes"):
        await hass.services.async_call("frontend", "reload_themes", blocking=True)
