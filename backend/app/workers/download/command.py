from dataclasses import dataclass


@dataclass(frozen=True)
class InspectionCommand:
    intent_id: str
    generation: int

    @property
    def task_id(self) -> str:
        return f"parse_{self.intent_id.replace('-', '')}_{self.generation}"


@dataclass(frozen=True)
class InspectionOutcome:
    status: str
    inspection_id: str | None = None
