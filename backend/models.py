from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

MediaType = Literal["movie", "tv"]


class Progress(BaseModel):
    model_config = ConfigDict(extra="forbid")
    status: Literal["not_started", "in_progress", "completed"]
    season: int | None = Field(default=None, ge=0, strict=True)
    last_completed_episode: int | None = Field(default=None, ge=1, strict=True)
    minutes: int | None = Field(default=None, ge=1, le=10000, strict=True)


class SaveSelection(BaseModel):
    model_config = ConfigDict(extra="forbid")
    media_type: MediaType
    source_id: int = Field(gt=0, strict=True)
    progress: Progress

    @model_validator(mode="after")
    def validate_progress_shape(self):
        p = self.progress
        if self.media_type == "tv":
            if p.minutes is not None or p.status == "completed":
                raise ValueError("TV progress uses the last completed episode.")
            if p.status == "in_progress" and (p.season is None or p.last_completed_episode is None):
                raise ValueError("Choose a season and last completed episode.")
        else:
            if p.season is not None or p.last_completed_episode is not None:
                raise ValueError("Movies do not have seasons or episodes.")
            if p.status == "in_progress" and p.minutes is None:
                raise ValueError("Enter the number of minutes watched.")
        if p.status != "in_progress" and any(
            v is not None for v in (p.season, p.last_completed_episode, p.minutes)
        ):
            raise ValueError("Only in-progress stories have a viewing position.")
        return self
