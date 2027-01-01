import json
import os
from copy import deepcopy
from typing import Any
from urllib.parse import quote

import requests
from google.auth import default
from google.auth.transport.requests import AuthorizedSession


DEFAULT_STATE: dict[str, Any] = {
    "armed": False,
    "emergency_stopped": True,
    "stop_reason": "Not armed",
    "day": "",
    "day_start_equity": None,
    "daily_option_spend_usd": 0.0,
    "processed_ticks": {},
    "active_orders": [],
    "active_tick": None,
    "active_tick_started_at": None,
    "last_cycle": None,
}


class StateStore:
    def __init__(self, bucket: str, object_name: str = "rh-executor/state.json"):
        if not bucket:
            raise ValueError("BROKER_STATE_BUCKET must be configured.")
        credentials, _ = default(
            scopes=["https://www.googleapis.com/auth/devstorage.read_write"]
        )
        self.session = AuthorizedSession(credentials)
        self.bucket = bucket
        self.object_name = object_name
        self.media_url = (
            "https://storage.googleapis.com/storage/v1/b/"
            f"{quote(bucket, safe='')}/o/{quote(object_name, safe='')}?alt=media"
        )
        self.upload_url = (
            "https://storage.googleapis.com/upload/storage/v1/b/"
            f"{quote(bucket, safe='')}/o"
        )

    def read(self) -> tuple[dict[str, Any], int]:
        response = self.session.get(self.media_url, timeout=10)
        if response.status_code == 404:
            return deepcopy(DEFAULT_STATE), 0
        response.raise_for_status()
        generation_header = response.headers.get("x-goog-generation")
        if generation_header is None:
            generation_response = self.session.get(
                self.media_url.replace("?alt=media", ""), timeout=10
            )
            generation_response.raise_for_status()
            generation_header = generation_response.json()["generation"]
        generation = int(generation_header)
        state = response.json()
        if not isinstance(state, dict):
            raise ValueError("Broker state object is invalid.")
        merged = deepcopy(DEFAULT_STATE)
        merged.update(state)
        return merged, generation

    def write(self, state: dict[str, Any], generation: int) -> int:
        params = {
            "uploadType": "media",
            "name": self.object_name,
            "ifGenerationMatch": str(generation),
        }
        response = self.session.post(
            self.upload_url,
            params=params,
            data=json.dumps(state, separators=(",", ":")),
            headers={"Content-Type": "application/json"},
            timeout=10,
        )
        if response.status_code == 412:
            raise StateConflict("Broker state changed concurrently.")
        response.raise_for_status()
        return int(response.json()["generation"])


class StateConflict(RuntimeError):
    pass


def get_state_store() -> StateStore:
    return StateStore(os.environ.get("BROKER_STATE_BUCKET", ""))


def update_state(store: StateStore, mutate, attempts: int = 5) -> dict[str, Any]:
    last_error: Exception | None = None
    for _ in range(attempts):
        state, generation = store.read()
        updated = mutate(dict(state))
        try:
            store.write(updated, generation)
            return updated
        except StateConflict as error:
            last_error = error
    raise last_error or StateConflict("Could not update broker state.")
