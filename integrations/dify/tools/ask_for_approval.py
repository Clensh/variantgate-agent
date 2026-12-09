import os
import sys
from collections.abc import Generator
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dify_plugin import Tool
from dify_plugin.entities.tool import ToolInvokeMessage
from variantgate_dify import SetupError, ask_and_wait, client_from, refused, summary_text


class AskForApprovalTool(Tool):
    def _invoke(self, tool_parameters: dict[str, Any]) -> Generator[ToolInvokeMessage, None, None]:
        try:
            result = ask_and_wait(client_from(self.runtime.credentials), tool_parameters or {})
        except SetupError as error:
            result = refused("error", str(error))
        for name in ("allowed", "status", "request_id", "decided_by", "reason"):
            yield self.create_variable_message(name, result[name])
        yield self.create_json_message(result)
        yield self.create_text_message(summary_text(result))
