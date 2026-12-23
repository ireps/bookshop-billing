import { shareLabel } from '../../domain/shareBasis'
import { useEffect, useState, type ReactNode } from 'react'
import { useForm, useWatch } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import type { z } from 'zod'
import { BookPlus, ClipboardList, Pencil, Search, Wallet } from 'lucide-react'
import { repository } from '../../db/localRepository'
import { PartnerService } from '../../services/masterData'
import { partnerFormSchema, percentToBps } from '../../forms/schemas'
import { useAppStore, type PartnerFocus } from '../../stores/appStore'
import Field, { FormGrid } from '../../components/Field'
import RowMenu from '../../components/RowMenu'
import DeleteButton from '../../components/DeleteButton'
import { Button } from '../../components/ui/button'
import { Badge, StatusBadge } from '../../components/ui/badge'
import { Card, CardContent, CardFooter, CardHeader, CardTitle } from '../../components/ui/card'
import { cn } from '../../lib/utils'
import BooksTab from './BooksTab'
import EditHistory from './EditHistory'
import Tabs from '../../components/Tabs'
import { defaultFair } from '../../domain/currentFair'
import { SettingsService } from '../../services/settings'
import { CreatorReportService, type CreatorReport } from '../../services/creatorReport'
import { CreatorBooks, CreatorMoney, CreatorSummary } from './CreatorSections'
import { BackButton } from '../../components/EntityLinks'
import { useSessionState } from '../../lib/useSessionState'
import FindDialog from './FindDialog'
import { SalesDays, ScopedBills } from './reportSections'
import type { Partner, TabProps } from './usePartnersData'

type Input = z.input<typeof partnerFormSchema>
type Output = z.output<typeof partnerFormSchema>

const formValues = (partner: Partner): Input => ({
  name: partner.name, partnerType: partner.partnerType, share: String(partner.defaultStoreShareBps / 100),
  contact: partner.contact, notes: partner.notes, active: String(partner.active) as 'true' | 'false', member: partner.member ?? false, shareBasis: partner.shareBasis ?? 'mrp',
})

interface Props extends TabProps {
  partner: Partner
  balancePaise: number
  colorClass: string
  onBack: () => void
  onDeleted: () => void
}

type Section = 'summary' | 'books' | 'days' | 'bills' | 'money' | 'details'
const SECTIONS: [Section, string][] = [['summary', 'Summary'], ['books', 'Books'], ['days', 'Sales by day'], ['bills', 'Bills'], ['money', 'Money'], ['details', 'Details & prices']]
const isSection = (value: string | undefined): value is Section => SECTIONS.some(([key]) => key === value)

/**
 * Everything about one partner on one page: their books with copies and money, sales day by day, the bills with their
 * books, what they are owed, and their details and prices. A period picker shows one fair or all fairs.
 */
export default function PartnerPage(props: Props) {
  const { partner, balancePaise, colorClass, onBack, onDeleted, data, refresh, setMessage, setError } = props
  const openForPartner = useAppStore((state) => state.openForPartner)
  const { register, handleSubmit, reset, control, formState: { errors } } = useForm<Input, unknown, Output>({
    resolver: zodResolver(partnerFormSchema),
    defaultValues: formValues(partner),
  })
  const share = useWatch({ control, name: 'share' })
  // Money changes need a reason for the edit history; contact, notes and the like do not.
  // Compared in basis points as the form saves them (33.3 × 100 is not exactly 3330 in floating point).
  const basis = useWatch({ control, name: 'shareBasis' })
  const shareChanged = percentToBps(share ?? '') !== partner.defaultStoreShareBps || (basis ?? 'mrp') !== (partner.shareBasis ?? 'mrp')
  const [reason, setReason] = useState('')
  const [reasonError, setReasonError] = useState('')

  const open = (task: PartnerFocus['task']) => openForPartner({ partnerId: partner.id, name: partner.name, task })
  // The open section is part of the page's address, so Back from a book lands on it again.
  // A partner with no books yet (just added) opens where their details and books are entered.
  const addressSection = useAppStore((state) => state.section)
  const changeSection = useAppStore((state) => state.setSection)
  const [firstSection] = useState<Section>(() => data.books.some((book) => book.creatorPartnerId === partner.id) || data.supplies.some((supply) => supply.settlementPartnerId === partner.id) ? 'summary' : 'details')
  const section: Section = isSection(addressSection) ? addressSection : firstSection
  const setSection = (next: Section) => changeSection(next)
  // The period stays as chosen while moving between partners and books.
  const [chosenPeriod, setPeriod] = useSessionState('partners.period', '', true)
  const period = chosenPeriod === 'all' || data.fairs.some((fair) => fair.id === chosenPeriod) ? chosenPeriod : defaultFair(data.fairs) || 'all'
  const fairId = period === 'all' ? undefined : period
  const [finding, setFinding] = useState(false)
  const [editingDetails, setEditingDetails] = useState(false)
  const [report, setReport] = useState<CreatorReport>()
  useEffect(() => {
    let cancelled = false
    void new CreatorReportService(repository).build(partner.id, fairId)
      .then((loaded) => { if (!cancelled) setReport(loaded) })
      .catch((caught) => { if (!cancelled) setError(caught instanceof Error ? caught.message : 'The partner’s figures could not be worked out') })
    return () => { cancelled = true }
  }, [partner.id, fairId, data, balancePaise, setError])
  // Money is behind the Finance PIN when one is set.
  const [hasPin, setHasPin] = useState<boolean>()
  const [unlocked, setUnlocked] = useState(false)
  useEffect(() => {
    let cancelled = false
    void new SettingsService(repository).hasPin().then((value) => { if (!cancelled) setHasPin(value) })
    return () => { cancelled = true }
  }, [])
  const showMoney = hasPin === false || unlocked
  const [bookFilter, setBookFilter] = useState('')
  const fairs = [...data.fairs].sort((left, right) => right.startDate.localeCompare(left.startDate) || left.name.localeCompare(right.name))
  const scope = fairId ? data.fairs.find((fair) => fair.id === fairId)?.name ?? 'This fair' : 'All fairs'

  async function save(values: Output) {
    setError(''); setMessage(''); setReasonError('')
    if (shareChanged && !reason.trim()) return setReasonError('Give a reason for changing the share')
    try {
      await new PartnerService(repository).update({ ...partner, ...values }, shareChanged ? reason.trim() : 'Partner details edited')
      setMessage(`${values.name} updated.`)
      setReason('')
      setEditingDetails(false)
      reset(undefined, { keepValues: true })
      await refresh()
    } catch (caught) { setError(caught instanceof Error ? caught.message : 'Partner could not be saved') }
  }

  const tasks: [PartnerFocus['task'], string, typeof BookPlus][] = [
    ['receive', 'Receive books', BookPlus], ['count', 'Count stock', ClipboardList], ['payment', 'Record payment', Wallet],
  ]

  return <div className="grid gap-5">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <BackButton fallbackLabel="All partners" onFallback={onBack} names={{ partner: (id) => data.partners.find((item) => item.id === id)?.name, book: (id) => data.books.find((item) => item.id === id)?.title }} />
      <Button variant="outline" onClick={() => setFinding(true)}><Search aria-hidden />Find a partner or book</Button>
    </div>
    {finding && <FindDialog partners={data.partners} books={data.books} onClose={() => setFinding(false)} />}
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div className="flex items-center gap-3">
        <span aria-hidden className={cn('grid size-12 shrink-0 place-items-center rounded-full text-lg font-semibold text-white', colorClass)}>{partner.name.slice(0, 1).toUpperCase()}</span>
        <div className="grid gap-1">
          <h2 className="text-xl font-semibold">{partner.name}</h2>
          <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
            <span className="capitalize">{partner.partnerType}</span>
            <span>· {shareLabel(partner)} to OnlyCartoons</span>
            {partner.member && <Badge variant="secondary">Member</Badge>}
            {!partner.active && <StatusBadge status="inactive" />}
          </div>
        </div>
      </div>
      <RowMenu label={partner.name}>
        <DeleteButton as="menu" type="Partner" id={partner.id} name={partner.name} onError={setError} onDone={(done) => { setMessage(done); onDeleted(); void refresh() }} />
      </RowMenu>
    </div>

    <div className="grid gap-2 sm:grid-cols-3" role="group" aria-label={`Work for ${partner.name}`}>
      {tasks.map(([task, label, Icon]) => <Button key={task} variant="outline" className="h-12" onClick={() => open(task)}><Icon aria-hidden />{label}</Button>)}
    </div>

    <div className="flex flex-wrap items-end justify-between gap-3">
      <Tabs label="Partner page sections" tabs={SECTIONS} value={section} onChange={setSection} />
      {section !== 'details' && <Field label="Period" className="w-56">
        <select value={period} onChange={(event) => setPeriod(event.target.value)}>
          {fairs.map((fair) => <option key={fair.id} value={fair.id}>{fair.name}{fair.status === 'closed' ? ' (closed)' : ''}</option>)}
          <option value="all">All fairs</option>
        </select>
      </Field>}
    </div>

    {section !== 'details' && !report && <p className="text-sm text-muted-foreground">Working out the figures…</p>}
    {section === 'summary' && report && <CreatorSummary report={report} scope={scope} showMoney={showMoney} hasPin={Boolean(hasPin)} onShowMoney={() => setSection('money')} onShowDays={() => setSection('days')} />}
    {section === 'books' && report && <CreatorBooks report={report} showMoney={showMoney} onMessage={setMessage} />}
    {section === 'days' && report && <SalesDays days={report.days} showMoney={showMoney} name={partner.name} onMessage={setMessage} />}
    {section === 'bills' && report && <ScopedBills name={partner.name} onMessage={setMessage}
      bills={bookFilter ? report.bills.filter((bill) => bill.bookIds.includes(bookFilter)) : report.bills}
      filter={report.books.length > 1 ? <Field label="Book" className="max-w-sm"><select value={bookFilter} onChange={(event) => setBookFilter(event.target.value)}>
        <option value="">All their books</option>{report.books.map((book) => <option key={book.bookId} value={book.bookId}>{book.title}</option>)}
      </select></Field> : undefined} />}
    {section === 'money' && report && <CreatorMoney report={report} scope={scope} locked={!showMoney} onUnlock={() => setUnlocked(true)} onRecordPayment={() => open('payment')} onMessage={setMessage} />}

    {section === 'details' && <section aria-label="Details">
      <Card>
        <CardHeader className="flex flex-row flex-wrap items-center justify-between gap-2">
          <CardTitle>Details</CardTitle>
          {!editingDetails && <Button variant="outline" size="sm" onClick={() => setEditingDetails(true)}><Pencil aria-hidden />Edit details</Button>}
        </CardHeader>
        {!editingDetails && <CardContent className="grid gap-3">
          <dl className="grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
            {([['Type', partner.partnerType === 'mixed' ? 'Creator and publisher' : partner.partnerType === 'creator' ? 'Creator' : 'Publisher'], ['OnlyCartoons share', shareLabel(partner)],
              ['Contact', partner.contact || '—'], ['Notes', partner.notes || '—'],
              ['Status', partner.active ? 'Active' : 'Inactive (hidden from Sales and Receive)'], ['OnlyCartoons member', partner.member ? 'Yes, shares the profit equally' : 'No']] as [string, ReactNode][])
              .map(([term, value]) => <div key={term} className="grid gap-0.5"><dt className="text-xs text-muted-foreground">{term}</dt><dd>{value}</dd></div>)}
          </dl>
          <EditHistory audits={data.audits} entityType="Partner" entityId={partner.id} />
        </CardContent>}
        {editingDetails && <CardContent className="grid gap-4">
          <FormGrid>
            <Field label="Name" error={errors.name?.message}><input {...register('name')} /></Field>
            <Field label="Type" error={errors.partnerType?.message}><select {...register('partnerType')}><option value="creator">Creator</option><option value="publisher">Publisher</option><option value="mixed">Creator and publisher</option></select></Field>
            <Field label="OnlyCartoons share (%)" error={errors.share?.message}><input type="number" min="0" max="100" step="0.01" inputMode="decimal" {...register('share')} /></Field>
            <Field label="OnlyCartoons share is taken on" hint={basis === 'sale' ? 'A % of the price each book sold for.' : 'A % of each book’s MRP; the partner gets the rest of the sale price.'}>
              <select {...register('shareBasis')}><option value="mrp">MRP (usual)</option><option value="sale">Sale price</option></select>
            </Field>
            <Field label="Contact" error={errors.contact?.message}><input {...register('contact')} /></Field>
            <Field label="Notes" error={errors.notes?.message}><input {...register('notes')} /></Field>
            <Field label="Status" error={errors.active?.message}><select {...register('active')}><option value="true">Active</option><option value="false">Inactive (hidden from Sales and Receive)</option></select></Field>
            <label className="flex min-h-11 items-center gap-3 text-sm font-medium sm:col-span-2">
              <input type="checkbox" className="size-5 accent-primary" {...register('member')} />
              OnlyCartoons member (shares the profit equally)
            </label>
            {shareChanged && <Field label="Reason for changing the share" error={reasonError} hint="New bills use the new share; saved bills keep theirs."><input value={reason} onChange={(event) => setReason(event.target.value)} /></Field>}
          </FormGrid>
        </CardContent>}
        {editingDetails && <CardFooter>
          <Button variant="outline" onClick={() => { reset(formValues(partner)); setReason(''); setReasonError(''); setEditingDetails(false) }}>Cancel</Button>
          <Button onClick={() => void handleSubmit(save)()}>Save details</Button>
        </CardFooter>}
      </Card>
    </section>}

    {section === 'details' && <section aria-label="Books and prices" className="grid gap-4">
      <BooksTab {...props} partnerId={partner.id} />
    </section>}
  </div>
}
