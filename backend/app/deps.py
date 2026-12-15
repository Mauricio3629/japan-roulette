"""Shared singletons wired at startup (see main.lifespan) and exposed as dependencies."""

from typing import Annotated

from fastapi import Depends, Request

from app.repositories.spots import SpotRepository
from app.services.places import PlacesClient


def get_repo(request: Request) -> SpotRepository:
    return request.app.state.repo


def get_places(request: Request) -> PlacesClient:
    return request.app.state.places


Repo = Annotated[SpotRepository, Depends(get_repo)]
Places = Annotated[PlacesClient, Depends(get_places)]
