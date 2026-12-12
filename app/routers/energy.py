"""GET /energy."""

from __future__ import annotations

from fastapi import APIRouter, Depends

from .. import analytics as an
from .. import services as svc
from ..data_store import DataStore
from ..energy import energy_analytics
from ..models import EnergyResponse, PartialPue
from .overview import RANGE_QUERY

router = APIRouter(tags=["energy"])


@router.get("/energy", response_model=EnergyResponse, summary="Integrated IT/cooling energy, partial PUE and rack efficiency")
def energy(range: str = RANGE_QUERY, store: DataStore = Depends(svc.get_store)) -> EnergyResponse:
    df = svc.require_data(store)
    win, start = an.window(df, range)
    result = energy_analytics(win, df, store.config)
    return EnergyResponse(
        **svc.envelope(store),
        range=range,
        window_start=None if start is None else start.to_pydatetime(),
        partial_pue_formula=PartialPue.model_fields["formula"].default,
        **result,
    )
