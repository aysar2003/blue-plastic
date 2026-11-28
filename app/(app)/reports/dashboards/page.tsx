import { redirect } from 'next/navigation'

/** Custom SME boards were removed. Old links land on the report centre. */
export default function RemovedDashboardsPage() {
  redirect('/reports')
}
