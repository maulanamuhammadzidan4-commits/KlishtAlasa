"""The published OpenAPI surface must match docs/M5_POLICY_CONTRACT.md."""

from app.main import app


def schema():
    return app.openapi()


def fields(name):
    model = schema()["components"]["schemas"][name]
    return set(model["properties"]), set(model.get("required", []))


def test_m5_paths_and_methods_are_exactly_the_documented_ones():
    found = {
        (path, method)
        for path, item in schema()["paths"].items()
        if "polic" in path or "audit" in path or "evaluat" in path
        for method in item
    }
    base = "/api/v1/policies"
    item = f"{base}/{{policy_id}}"
    assert found == {
        (base, "get"),
        (base, "post"),
        (item, "get"),
        (item, "patch"),
        (f"{item}/approve", "post"),
        (f"{item}/pause", "post"),
        (f"{item}/resume", "post"),
        (f"{item}/overrides", "post"),
        (f"{item}/overrides/{{override_id}}/end", "post"),
        ("/api/v1/extension/policies", "get"),
    }


def test_request_and_response_fields():
    everything = {"revision", "domain", "reason", "duration_minutes"}
    assert fields("OverrideCreate") == (everything, everything)
    properties = schema()["components"]["schemas"]["OverrideCreate"]["properties"]
    assert properties["duration_minutes"]["enum"] == [5, 15, 30]

    override = {"id", "domain", "reason", "duration_minutes", "created_at", "expires_at"}
    assert fields("OverrideRead") == (override, override)
    exception = {"id", "domain", "expires_at"}
    assert fields("ExtensionException") == (exception, exception)

    policy = {
        "id", "name", "description", "status", "rule_type", "rule_config", "rule_config_version",
        "created_by", "revision", "approved_at", "created_at", "updated_at", "active_overrides",
    }
    assert fields("PolicyRead") == (policy, policy)
    assert "exceptions" in fields("ExtensionPolicy")[1]
