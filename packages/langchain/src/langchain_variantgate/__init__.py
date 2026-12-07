"""LangChain middleware that asks a person in VariantGate before a tool call runs.

from langchain.agents import create_agent
from langchain_variantgate import VariantGateMiddleware

agent = create_agent(
    model,
    tools=[send_invoice, search_docs],
    middleware=[VariantGateMiddleware(["send_invoice"], agent="billing-agent")],
)
"""

from ._request import Approvals, ToolPolicy
from ._version import __version__
from .middleware import VariantGateMiddleware

__all__ = ["Approvals", "ToolPolicy", "VariantGateMiddleware", "__version__"]
