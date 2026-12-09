import os
import sys
from typing import Any

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))

from dify_plugin import ToolProvider
from dify_plugin.errors.tool import ToolProviderCredentialValidationError
from variantgate_dify import SetupError, check_key, client_from


class VariantGateProvider(ToolProvider):
    def _validate_credentials(self, credentials: dict[str, Any]) -> None:
        try:
            check_key(client_from(credentials))
        except SetupError as error:
            raise ToolProviderCredentialValidationError(str(error)) from error
