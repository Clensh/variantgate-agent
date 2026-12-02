"""Call the tool directly, the way an agent would.

    export VARIANTGATE_KEY=...   # an agent key from variantgate.com/connect
    python main.py ana@example.com 120.00

To give it to an agent instead:

    from langchain.agents import create_agent
    agent = create_agent(model, tools=[send_invoice])  # any chat model
"""

import sys

from send_invoice import send_invoice

if __name__ == "__main__":
    email, amount = sys.argv[1:3] if len(sys.argv) >= 3 else ("ana@example.com", "120.00")
    print(send_invoice.invoke({"customer_email": email, "amount_eur": amount}))
