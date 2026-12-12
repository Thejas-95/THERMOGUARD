import { useMemo } from 'react'
import { useSearchParams } from 'react-router-dom'
import { useTelemetry } from '../hooks/useTelemetry.jsx'
import { PageHeader, SegmentedControl } from '../components/ui/primitives.jsx'
import { HeatmapFloor } from '../components/heatmap/HeatmapFloor.jsx'
import { HeatmapLegend } from '../components/heatmap/HeatmapLegend.jsx'
import { RackDetail } from '../components/racks/RackDetail.jsx'

const LAYERS = [
  { value: 'temperature', label: 'Temperature' },
  { value: 'power', label: 'Power' },
  { value: 'airflow', label: 'Airflow' },
]

export default function ThermalHeatmap() {
  const { racks, thresholds, metrics } = useTelemetry()
  const [params, setParams] = useSearchParams()
  const layer = LAYERS.some((l) => l.value === params.get('layer')) ? params.get('layer') : 'temperature'
  const requested = params.get('rack')
  const selected = racks.find((r) => r.id === requested) ?? metrics.hottest

  const ranges = useMemo(
    () => ({
      power: [Math.min(...racks.map((r) => r.power)), Math.max(...racks.map((r) => r.power))],
      airflow: [Math.min(...racks.map((r) => r.airflow)), Math.max(...racks.map((r) => r.airflow))],
    }),
    [racks],
  )

  const update = (key, value) => {
    const next = new URLSearchParams(params)
    next.set(key, value)
    setParams(next, { replace: true })
  }

  return (
    <div className="flex flex-col gap-10">
      <PageHeader
        eyebrow="Thermal heatmap / Hall 1"
        title="The floor, in heat."
        description="A live plan view of Hall 1: four rows of five racks between alternating cold and hot aisles, served by four CRAH units. Select any rack to inspect it."
        actions={<SegmentedControl label="Heatmap layer" options={LAYERS} value={layer} onChange={(v) => update('layer', v)} />}
      />

      <div className="grid gap-6 2xl:grid-cols-[minmax(0,1fr)_26rem]">
        <div className="flex min-w-0 flex-col gap-5">
          <HeatmapFloor
            racks={racks}
            layer={layer}
            thresholds={thresholds}
            ranges={ranges}
            selectedId={selected.id}
            onSelect={(id) => update('rack', id)}
          />
          <div className="flex flex-wrap items-end justify-between gap-4">
            <HeatmapLegend layer={layer} thresholds={thresholds} ranges={ranges} />
            <p className="font-mono text-[11px] uppercase tracking-widest text-steel">
              {metrics.criticalCount} critical · {metrics.warningCount} warning · {metrics.normalCount} normal
            </p>
          </div>
        </div>

        <aside aria-label="Selected rack" className="rounded-xs border border-paper/10 bg-graphite/60 p-6">
          <div key={selected.id} className="fade-in">
            <RackDetail rack={selected} titleId="heatmap-rack-title" />
          </div>
        </aside>
      </div>
    </div>
  )
}
