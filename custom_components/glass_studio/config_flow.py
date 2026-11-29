"""Config flow for Glass Studio."""

from __future__ import annotations

from typing import Any

from homeassistant.config_entries import ConfigFlow, ConfigFlowResult

from .const import DOMAIN


class GlassStudioConfigFlow(ConfigFlow, domain=DOMAIN):
    """Single-step flow: nothing to configure, everything lives in the panel."""

    VERSION = 1

    async def async_step_user(self, user_input: dict[str, Any] | None = None) -> ConfigFlowResult:
        if self._async_current_entries():
            return self.async_abort(reason="single_instance_allowed")
        if user_input is not None:
            return self.async_create_entry(title="Glass Studio", data={})
        return self.async_show_form(step_id="user")
