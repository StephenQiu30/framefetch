from dataclasses import dataclass


@dataclass(frozen=True)
class SkillCommand:
    job_id: str
    run_id: str
    run_no: int
    timeout_seconds: float = 900

    @property
    def owner(self) -> str:
        return f"skill/{self.job_id}/{self.run_id}/{self.run_no}"
