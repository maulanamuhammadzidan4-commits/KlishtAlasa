"""Deterministic, domain-based activity classification.

Deliberately small and conservative. A domain is classified only when the
domain (or a parent domain) appears in ``DOMAIN_RULES``; everything else is
``unclassified`` with source ``unknown``. No AI, no page content, no
per-path rules (paths are never stored), so ambiguous multi-purpose sites
(e.g. video or social platforms) are intentionally left unclassified.
"""

from app.models.activity import ActivityCategory, ClassificationSource

L = ActivityCategory.LEARNING
R = ActivityCategory.RESEARCH
E = ActivityCategory.ENTERTAINMENT
C = ActivityCategory.COMMUNICATION

# Registrable domain or specific host -> category. Edit here to extend.
DOMAIN_RULES: dict[str, ActivityCategory] = {
    # learning
    "khanacademy.org": L,
    "coursera.org": L,
    "edx.org": L,
    "duolingo.com": L,
    "jisho.org": L,
    "bunpro.jp": L,
    "wanikani.com": L,
    # research
    "arxiv.org": R,
    "scholar.google.com": R,
    "jstor.org": R,
    "semanticscholar.org": R,
    # entertainment (single-purpose streaming services only)
    "netflix.com": E,
    "twitch.tv": E,
    "tiktok.com": E,
    # communication
    "mail.google.com": C,
    "outlook.live.com": C,
    "outlook.office.com": C,
    "web.whatsapp.com": C,
    "web.telegram.org": C,
    "teams.microsoft.com": C,
}


def classify_domain(domain: str) -> tuple[ActivityCategory, ClassificationSource]:
    """Return (category, source) for an already-normalized domain.

    The most specific (longest) matching rule wins; a rule matches the exact
    domain or any subdomain of it.
    """
    labels = domain.split(".")
    for i in range(len(labels) - 1):  # longest suffix first
        candidate = ".".join(labels[i:])
        category = DOMAIN_RULES.get(candidate)
        if category is not None:
            return category, ClassificationSource.RULE
    return ActivityCategory.UNCLASSIFIED, ClassificationSource.UNKNOWN
