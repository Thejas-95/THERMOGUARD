import { BrainCircuit, LayoutDashboard, Server, Settings, Snowflake, Thermometer, Zap } from 'lucide-react'

export const NAV_ITEMS = [
  { to: '/', label: 'Facility Overview', icon: LayoutDashboard, end: true },
  { to: '/racks', label: 'Rack Intelligence', icon: Server },
  { to: '/heatmap', label: 'Thermal Heatmap', icon: Thermometer },
  { to: '/predictions', label: 'AI Predictions', icon: BrainCircuit },
  { to: '/cooling', label: 'Cooling Optimization', icon: Snowflake },
  { to: '/energy', label: 'Energy Analytics', icon: Zap },
  { to: '/settings', label: 'Settings', icon: Settings },
]
