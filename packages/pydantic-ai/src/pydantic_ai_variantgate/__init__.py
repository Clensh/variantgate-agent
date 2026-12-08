"""A Pydantic AI capability that asks a person in VariantGate before a tool call runs.

from pydantic_ai import Agent
from pydantic_ai_variantgate import VariantGateCapability

agent = Agent(
    model,
    tools=[send_invoice, search_docs],
    capabilities=[VariantGateCapability(["send_invoice"], agent="billing-agent")],
)
"""

from ._request import Approvals, ToolPolicy
from ._version import __version__
from .capability import VariantGateCapability

__all__ = ["Approvals", "ToolPolicy", "VariantGateCapability", "__version__"]
