import os
import sys
from collections.abc import Generator
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage
from variantgate_dify import SetupError, client_from, report


class ReportOutcomeTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        try:
            result = report(client_from(self.runtime.credentials), tool_parameters or {})
        except SetupError as error:
            result = {"recorded": False, "reason": str(error)}
        yield self.create_variable_message("recorded", result["recorded"])
        yield self.create_json_message(result)
        yield self.create_text_message(result["reason"])
