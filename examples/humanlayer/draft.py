# /// script
# requires-python = ">=3.9"
# dependencies = ["variantgate==0.10.0"]
# ///
"""Review a sample draft with a real inbox and a decorated Python function."""

import argparse
import getpass
import warnings

from variantgate import (
    ApprovalClient,
    ChangedApprovalError,
    NotApprovedError,
    VariantGateError,
)


def prepare(client, outbox):
    @client.require_approval(
        "demo.email.draft",
        lambda to, subject, body: f"Simulate saving a draft for {to} about {subject}",
        preview=lambda to, subject, body: {
            "kind": "email",
            "to": [to],
            "subject": subject,
            "body": body,
        },
        ttl_seconds=120,
        timeout=120,
    )
    def save_draft(to, subject, body):
        outbox.append((to, subject, body))
        return "Saved one sample draft in memory. No mail sent."

    return save_draft


def connect(*, bundled):
    print("Create a key under Agents and keep your inbox open.")
    campaign = "decorator_bundle" if bundled else "decorator_trial"
    print(
        "https://variantgate.com/login?from=decorator-trial&utm_source=github"
        f"&utm_medium=cli&utm_campaign={campaign}"
    )
    with warnings.catch_warnings():
        warnings.simplefilter("error", getpass.GetPassWarning)
        key = getpass.getpass("Agent key (hidden): ").strip()
    if not key or not key.isascii() or not key.isprintable() or " " in key:
        raise ValueError
    return ApprovalClient("decorator-trial", key=key, environ={})


def main():
    parser = argparse.ArgumentParser(description=__doc__, allow_abbrev=False)
    parser.add_argument("--inbox", required=True, action="store_true", help="request a decision")
    parser.parse_args()
    return review(bundled=False)


def review(*, bundled):
    outbox = []
    try:
        save = prepare(connect(bundled=bundled), outbox)
        print("Review demo.email.draft within two minutes.")
        print(save("reader@example.invalid", "Delivery", "Order 42 is ready."))
    except ChangedApprovalError:
        print("The approved version differs. The original draft was blocked.")
        return 3
    except NotApprovedError:
        print("No approval. The draft was blocked.")
        return 1
    except (getpass.GetPassWarning, EOFError, OSError, ValueError, VariantGateError):
        print("Check the terminal, key and connection. No automatic retry.")
        return 2
    finally:
        print("Drafts in memory:", len(outbox))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
