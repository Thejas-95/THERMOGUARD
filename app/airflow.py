"""Airflow loop: cooling unit -> cooled supply air -> server inlet -> server (adds heat) -> fan exhaust
-> back to the cooling unit, which removes the heat and sends the air round again.

Every stage is either read from the data, calculated from it by the formula given, or null with a
reason. Physical constants and the optional rack inlet area come from config.yaml (not data).
"""

from __future__ import annotations

import math
from typing import Any

from .analytics import r
from .config import AppConfig

SUPPLY_ASSUMPTION = (
    "Closed loop at steady state with no warm air mixing in between the cooling unit and the server inlet, "
    "so the cooled supply air equals the measured inlet air."
)
HEAT_ASSUMPTION = "Electrical power drawn by IT equipment is dissipated as heat into the air passing through it."
STEADY_STATE = "Steady state: the cooling unit removes all the heat the servers add."
NEED_AREA = "requires airflow.rack_inlet_area_m2 in config.yaml (airflow_m_s is a velocity, not a volume)"
LOOP_ORDER = ["supply_air_c", "inlet_air_c", "heat_added_w", "exhaust_air_c", "cooling_power_w"]


def _stage(key: str, label: str, value: float | None, unit: str, provenance: str, **extra: Any) -> dict[str, Any]:
    if value is not None and not math.isfinite(value):
        value = None
    return {"key": key, "label": label, "value": r(value, 3), "unit": unit, "provenance": provenance, **extra}


def rack_stages(row: Any, cfg: AppConfig) -> list[dict[str, Any]]:
    """Loop stages for one rack reading (a row with the CSV columns)."""
    af = cfg.airflow
    inlet = float(row.temperature_c)
    power = float(row.power_consumption_w)
    velocity = float(row.airflow_m_s)
    cooling = float(row.cooling_power_w)

    supply_measured = getattr(row, "supply_air_temp_c", None)
    if supply_measured is not None and supply_measured == supply_measured:  # not NaN
        supply = _stage("supply_air_c", "Cooled air leaving the cooling unit", float(supply_measured), "°C", "measured",
                        source_column="supply_air_temp_c")
    else:
        supply = _stage("supply_air_c", "Cooled air leaving the cooling unit", inlet, "°C", "calculated",
                        formula="supply_air_c = inlet_air_c", assumption=SUPPLY_ASSUMPTION)

    stages = [
        supply,
        _stage("inlet_air_c", "Air entering the server (inlet)", inlet, "°C", "measured", source_column="temperature_c"),
        _stage("heat_added_w", "Heat the server adds to the air", power, "W", "calculated",
               formula="heat_added_w = power_consumption_w", assumption=HEAT_ASSUMPTION),
        _stage("airflow_m_s", "Air speed through the rack", velocity, "m/s", "measured", source_column="airflow_m_s"),
    ]

    if af.rack_inlet_area_m2 is None:
        stages += [
            _stage("volume_flow_m3_s", "Air volume through the rack", None, "m³/s", "not_available", reason=NEED_AREA),
            _stage("temperature_rise_c", "Temperature rise across the server", None, "°C", "not_available", reason=NEED_AREA),
            _stage("exhaust_air_c", "Hot air leaving through the fan", None, "°C", "not_available", reason=NEED_AREA),
        ]
    else:
        volume = velocity * af.rack_inlet_area_m2
        mass_heat = af.air_density_kg_m3 * volume * af.air_specific_heat_j_kg_k
        rise = power / mass_heat if mass_heat > 0 else None
        stages += [
            _stage("volume_flow_m3_s", "Air volume through the rack", volume, "m³/s", "calculated",
                   formula="volume_flow_m3_s = airflow_m_s × rack_inlet_area_m2"),
            _stage("temperature_rise_c", "Temperature rise across the server", rise, "°C",
                   "calculated" if rise is not None else "not_available",
                   formula="ΔT = heat_added_w / (air_density × volume_flow × air_specific_heat)",
                   reason=None if rise is not None else "airflow is zero, so the rise is undefined"),
            _stage("exhaust_air_c", "Hot air leaving through the fan", None if rise is None else inlet + rise, "°C",
                   "calculated" if rise is not None else "not_available",
                   formula="exhaust_air_c = inlet_air_c + ΔT", assumption=HEAT_ASSUMPTION,
                   reason=None if rise is not None else "airflow is zero, so the rise is undefined"),
        ]

    stages.append(_stage("cooling_power_w", "Power the cooling uses for this rack", cooling, "W", "measured",
                         source_column="cooling_power_w"))
    stages.append(
        _stage("heat_per_cooling_w", "Heat removed per watt of cooling", power / cooling if cooling > 0 else None, "W/W",
               "calculated" if cooling > 0 else "not_available",
               formula="heat_added_w / cooling_power_w", assumption=STEADY_STATE,
               reason=None if cooling > 0 else "cooling_power_w is zero")
    )
    return stages


def facility_stages(snap: Any) -> list[dict[str, Any]]:
    """Whole-facility totals at one reading (all racks reporting at that timestamp)."""
    heat = float(snap["power_consumption_w"].sum())
    cooling = float(snap["cooling_power_w"].sum())
    return [
        _stage("racks_reporting", "Racks reporting", float(len(snap)), "racks", "measured"),
        _stage("mean_inlet_air_c", "Average inlet air", float(snap["temperature_c"].mean()), "°C", "calculated",
               formula="mean(temperature_c)"),
        _stage("heat_added_w", "Heat added by all servers", heat, "W", "calculated",
               formula="Σ power_consumption_w", assumption=HEAT_ASSUMPTION),
        _stage("cooling_power_w", "Power used by cooling", cooling, "W", "calculated", formula="Σ cooling_power_w"),
        _stage("heat_per_cooling_w", "Heat removed per watt of cooling", heat / cooling if cooling > 0 else None, "W/W",
               "calculated" if cooling > 0 else "not_available", formula="Σ heat_added_w / Σ cooling_power_w",
               assumption=STEADY_STATE, reason=None if cooling > 0 else "total cooling power is zero"),
    ]
