"""Pydantic v2 response/request schemas. Every response carries `as_of` and `data_source`.

Values that cannot be computed from the data are `None` with an accompanying `*_reason`
or `reason` string; they are never filled with a placeholder.
"""

from __future__ import annotations

from datetime import datetime
from typing import Literal, Optional, Union

from pydantic import BaseModel, ConfigDict, Field

Status = Literal["normal", "warning", "critical"]
Band = Literal["cool", "normal", "elevated", "critical"]
RiskLevel = Literal["low", "watch", "elevated", "high"]
RecType = Literal["INSPECT", "INCREASE", "REBALANCE", "REDUCE"]
RecStatus = Literal["open", "acknowledged", "dismissed"]
EvidenceValue = Union[float, int, str, bool, None]


class Schema(BaseModel):
    model_config = ConfigDict(populate_by_name=True)


class Envelope(Schema):
    as_of: Optional[datetime] = Field(description="Latest timestamp present in the data (never the server clock).")
    data_source: str


# ---------------------------------------------------------------- shared pieces
class ValidationIssue(Schema):
    row: Optional[int] = Field(None, description="0-based row index in the submitted data; null for file-level issues.")
    column: Optional[str] = None
    value: Optional[str] = None
    message: str


class ThresholdsOut(Schema):
    cool_below_c: float
    warning_c: float
    critical_c: float
    active_power_w: float


class BandDef(Schema):
    band: Band
    status: Status
    min_c: Optional[float] = Field(None, description="Inclusive lower bound; null = unbounded.")
    max_c: Optional[float] = Field(None, description="Exclusive upper bound; null = unbounded.")


class RackReading(Schema):
    rack_id: str
    timestamp: datetime
    temperature_c: float
    power_consumption_w: float
    airflow_m_s: float
    server_utilization_pct: float
    cooling_power_w: float
    band: Band
    status: Status


class AnomalyModelInfo(Schema):
    model: str = "ordinary least squares, pooled across racks and timestamps"
    formula: str = "temperature_c ~ 1 + power_consumption_w + airflow_m_s + server_utilization_pct"
    available: bool
    reason: Optional[str] = None
    n_samples: int
    min_samples: int
    r_squared: Optional[float] = None
    residual_std: Optional[float] = Field(None, description="sqrt(SSE / (n - p)), °C")
    threshold_c: Optional[float] = Field(None, description="residual_std_multiplier × residual_std, °C")
    residual_std_multiplier: float
    coefficients: Optional[dict[str, float]] = None


class AnomalyPoint(Schema):
    rack_id: str
    timestamp: datetime
    measured_c: float
    expected_c: Optional[float] = None
    residual_c: Optional[float] = None
    threshold_c: Optional[float] = None
    is_anomaly: Optional[bool] = None
    message: Optional[str] = None
    reason: Optional[str] = None


# ---------------------------------------------------------------- meta / health
class MetaResponse(Envelope):
    row_count: int
    rack_count: int
    rack_ids: list[str]
    timestamp_count: int
    first_timestamp: Optional[datetime]
    latest_timestamp: Optional[datetime]
    sampling_interval_hours: Optional[float]
    sampling_interval_reason: Optional[str] = None
    sampling_interval_method: str = "median difference between consecutive distinct timestamps"
    units: dict[str, str]
    ingested_row_count: int = Field(description="Rows added through ingestion after the initial file load.")
    load_errors: list[ValidationIssue]
    topology_loaded: bool
    thresholds: ThresholdsOut
    data_version: int


class HealthResponse(Envelope):
    status: Literal["ok", "no_data"]
    row_count: int
    data_version: int


# ---------------------------------------------------------------- ingestion
class ReadingIn(Schema):
    timestamp: str
    rack_id: str
    temperature_c: float
    power_consumption_w: float
    airflow_m_s: float
    server_utilization_pct: float
    cooling_power_w: float


class IngestConflict(Schema):
    timestamp: datetime
    rack_id: str
    message: str


class IngestResponse(Envelope):
    source: str
    received: int
    accepted: int
    duplicates_skipped: int
    conflicts: list[IngestConflict]
    errors: list[ValidationIssue]
    data_version: int


# ---------------------------------------------------------------- alerts
class Alert(Schema):
    id: str
    rack_id: str
    type: Literal["critical", "warning", "anomaly"]
    timestamp: datetime = Field(description="Timestamp of the reading that caused the alert.")
    message: str
    temperature_c: float
    threshold_c: Optional[float] = None
    residual_c: Optional[float] = None
    read: bool


class AlertsResponse(Envelope):
    count: int
    unread_count: int
    alerts: list[Alert]


class UnreadCountResponse(Envelope):
    unread_count: int
    total: int


class MarkReadResponse(Envelope):
    marked: int


# ---------------------------------------------------------------- recommendations
class Recommendation(Schema):
    id: str
    type: RecType
    rack_id: str
    target_rack_id: Optional[str] = None
    priority: int = Field(description="1 = most urgent")
    title: str
    action: str
    rationale: str
    evidence: dict[str, EvidenceValue]
    estimated_cooling_kw_delta: Optional[float] = None
    estimated_cooling_kw_delta_reason: Optional[str] = None
    status: RecStatus
    status_changed_at_utc: Optional[datetime] = Field(
        None, description="Wall-clock time of the last acknowledge/dismiss (audit only, not data)."
    )


class RecommendationsResponse(Envelope):
    thermal_safety_status: Status
    disclaimer: str
    count: int
    recommendations: list[Recommendation]


class RecommendationStatusResponse(Envelope):
    id: str
    status: RecStatus
    disclaimer: str


class Guardrail(Schema):
    id: str
    rule: str


class BlockedRack(Schema):
    rack_id: str
    reasons: list[str]


class CoolingEffectInfo(Schema):
    formula: str = "temperature_c ~ 1 + cooling_power_w + power_consumption_w (pooled OLS)"
    available: bool
    reason: Optional[str] = None
    n_samples: int
    coefficient_c_per_w: Optional[float] = None
    t_statistic: Optional[float] = None
    min_abs_t: float


class OptimizationSummary(Envelope):
    current_cooling_kw: Optional[float]
    current_it_kw: Optional[float]
    thermal_safety_status: Status
    guardrails: list[Guardrail]
    eligible_for_reduction: list[str]
    blocked_from_reduction: list[BlockedRack]
    recommendation_counts: dict[str, int]
    cooling_effect_model: CoolingEffectInfo
    disclaimer: str


# ---------------------------------------------------------------- overview
class TemperatureStats(Schema):
    average_c: Optional[float]
    min_c: Optional[float]
    min_rack_id: Optional[str]
    max_c: Optional[float]
    max_rack_id: Optional[str]


class PartialPue(Schema):
    value: Optional[float]
    formula: str = "(IT power + cooling power) / IT power"
    note: str = (
        "Partial PUE (cooling overhead ratio). The data contains no other facility loads "
        "(lighting, UPS/distribution losses, etc.), so this is not a full PUE."
    )
    reason: Optional[str] = None


class OverviewPoint(Schema):
    timestamp: datetime
    rack_count: int
    avg_temperature_c: float
    max_temperature_c: float
    hottest_rack_id: str
    warning_threshold_c: float
    critical_threshold_c: float
    it_power_kw: float
    cooling_power_kw: float


class OverviewResponse(Envelope):
    range: str
    window_start: Optional[datetime]
    system_status: Status
    total_racks: int
    racks_reporting_at_latest: int
    active_racks: int
    active_power_threshold_w: float
    temperature: TemperatureStats
    alert_counts: dict[str, int]
    it_power_kw: Optional[float]
    cooling_power_kw: Optional[float]
    cooling_pct_of_it: Optional[float]
    partial_pue: PartialPue
    time_series: list[OverviewPoint]
    rack_status_summary: dict[str, int]
    recent_alerts: list[Alert]
    top_recommendations: list[Recommendation]
    disclaimer: str


# ---------------------------------------------------------------- racks
class RackSummary(RackReading):
    row: Optional[str] = None
    zone: Optional[str] = None
    active: bool
    reporting_at_latest: bool = Field(description="False if the rack has no reading at the fleet's latest timestamp.")
    recent_temperatures_c: Optional[list[float]] = Field(
        None, description="The rack's last `spark` measured temperatures, oldest first (only when spark > 0)."
    )


class RackListResponse(Envelope):
    count: int
    racks: list[RackSummary]


class HorizonForecast(Schema):
    horizon_intervals: int
    horizon_hours: float
    target_timestamp: datetime
    predicted_c: float
    lower_c: Optional[float] = None
    upper_c: Optional[float] = None
    interval_reason: Optional[str] = None


class RackForecast(Schema):
    rack_id: str
    model: str
    available: bool
    reason: Optional[str] = None
    n_points: int
    min_points: int
    current_temperature_c: Optional[float] = None
    current_timestamp: Optional[datetime] = None
    slope_c_per_h: Optional[float] = None
    intercept_c: Optional[float] = Field(None, description="Fitted temperature at the rack's first point used.")
    r_squared: Optional[float] = None
    residual_std_error: Optional[float] = None
    forecasts: list[HorizonForecast] = []
    risk_level: Optional[RiskLevel] = None
    risk_reason: Optional[str] = None
    explanation: list[str] = []


class RackDetailResponse(Envelope):
    rack_id: str
    row: Optional[str]
    zone: Optional[str]
    range: str
    window_start: Optional[datetime]
    latest: RackReading
    history: list[RackReading]
    anomaly: Optional[AnomalyPoint]
    forecast: RackForecast


# ---------------------------------------------------------------- heatmap
class HeatmapCell(Schema):
    rack_id: str
    grid_position: int
    row: Optional[str] = None
    zone: Optional[str] = None
    temperature_c: float
    band: Band
    status: Status
    power_consumption_w: float
    airflow_m_s: float
    server_utilization_pct: float
    cooling_power_w: float
    model_expectation_c: Optional[float] = None
    residual_c: Optional[float] = None
    is_anomaly: Optional[bool] = None
    anomaly_reason: Optional[str] = None


class HeatmapResponse(Envelope):
    timestamp: datetime
    available_timestamps: list[datetime]
    layout: Literal["topology", "grid"]
    grid_columns: int
    topology_loaded: bool
    bands: list[BandDef]
    anomaly_model: AnomalyModelInfo
    cells: list[HeatmapCell]


# ---------------------------------------------------------------- predictions
class PredictionsResponse(Envelope):
    model: str
    note: str
    sampling_interval_hours: Optional[float]
    horizons_intervals: list[int]
    confidence_level: float
    min_points: int
    fleet_avg_utilization_pct: Optional[float]
    fleet_avg_airflow_m_s: Optional[float]
    racks: list[RackForecast]
    anomaly_model: AnomalyModelInfo
    anomalies_at_latest: list[AnomalyPoint]


class RackPredictionResponse(Envelope):
    model: str
    sampling_interval_hours: Optional[float]
    forecast: RackForecast
    anomaly_model: AnomalyModelInfo
    anomaly_history: list[AnomalyPoint]


# ---------------------------------------------------------------- energy
class EnergyInterval(Schema):
    start: datetime
    end: datetime
    hours: float
    racks_integrated: int
    it_energy_kwh: float
    cooling_energy_kwh: float


class SkippedInterval(Schema):
    start: datetime
    end: datetime
    hours: float
    reason: str


class EnergyPoint(Schema):
    timestamp: datetime
    rack_count: int
    it_power_kw: float
    cooling_power_kw: float
    cooling_to_it_ratio: Optional[float]
    partial_pue: Optional[float]


class RackEfficiency(Schema):
    rank: int
    rack_id: str
    samples: int
    it_power_sum_w: float
    cooling_power_sum_w: float
    cooling_w_per_it_w: float
    efficiency_gap_vs_best: float = Field(description="cooling_w_per_it_w minus the best rack's value (observation).")


class EfficiencyBenchmark(Schema):
    best_rack_id: Optional[str]
    best_cooling_w_per_it_w: Optional[float]
    label: str = "Observed best-performing rack in the window. This is an observation, not a projected saving."


class EnergyTotals(Schema):
    it_energy_kwh: float
    cooling_energy_kwh: float
    cooling_to_it_ratio: Optional[float]
    partial_pue: Optional[float]


class EnergyResponse(Envelope):
    range: str
    window_start: Optional[datetime]
    integration_method: str
    integration_formula: str
    sampling_interval_hours: Optional[float]
    partial_pue_formula: str
    totals: EnergyTotals
    intervals: list[EnergyInterval]
    skipped_intervals: list[SkippedInterval]
    per_timestamp: list[EnergyPoint]
    rack_efficiency: list[RackEfficiency]
    efficiency_benchmark: EfficiencyBenchmark
    notes: list[str]


# ---------------------------------------------------------------- replay timeline and UI settings
class TimelineResponse(Envelope):
    timestamps: list[datetime] = Field(description="Every distinct reading time in the data, oldest first.")
    replay_header: str = Field(description="Send this header with an ISO timestamp to view the data as of that reading.")


class UiSettings(Schema):
    refresh_ms: Literal[2000, 5000, 10000] = Field(2000, description="How often the dashboard advances to the next real reading.")
    live_enabled: bool = Field(True, description="Whether the dashboard steps through the readings automatically.")


class UiSettingsResponse(UiSettings):
    allowed_refresh_ms: list[int]
    stored_in: Literal["supabase", "sqlite"]


class UiSettingsUpdate(Schema):
    refresh_ms: Optional[Literal[2000, 5000, 10000]] = None
    live_enabled: Optional[bool] = None


# ---------------------------------------------------------------- airflow loop
Provenance = Literal["measured", "calculated", "not_available"]


class LoopStage(Schema):
    key: str
    label: str
    value: Optional[float]
    unit: str
    provenance: Provenance
    source_column: Optional[str] = Field(None, description="CSV column the value was read from, when measured.")
    formula: Optional[str] = None
    assumption: Optional[str] = None
    reason: Optional[str] = Field(None, description="Why the value is null.")


class RackLoop(Schema):
    rack_id: str
    timestamp: datetime
    status: Status
    reporting_at_latest: bool
    stages: list[LoopStage]


class AirflowConstants(Schema):
    rack_inlet_area_m2: Optional[float]
    air_density_kg_m3: float
    air_specific_heat_j_kg_k: float


class AirflowLoopResponse(Envelope):
    rack_ids: list[str]
    rack: RackLoop
    facility: list[LoopStage]
    constants: AirflowConstants
    loop: list[str] = Field(description="Order of the stages around the loop.")
    disclaimer: str
