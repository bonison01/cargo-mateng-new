// /home/claude/cargoflow/src/pages/public/Legal.tsx
// Public legal pages for the cargo service: Privacy Policy, Terms of Service, Shipping & Refund Policy, Prohibited Items.
// Fill in the three [bracketed] values in COMPANY below, once, and every page updates.
import { useEffect } from 'react'
import { Link } from 'react-router-dom'

const COMPANY = {
  name: 'Mateng Delivery Cargo',
  phone: '6009709928',
  hours: '9 AM – 5 PM',
  email: '[support email]',
  address: '[registered office address]',
  court: '[city] courts', // e.g. "Imphal courts" or "Delhi courts"
  updated: '8 December 2026',
}

/** A block is a paragraph (string) or a bullet list (string[]). */
type Block = string | string[]
type Section = { title: string; blocks: Block[] }

const PAGES = [
  { to: '/privacy', label: 'Privacy Policy' },
  { to: '/terms', label: 'Terms of Service' },
  { to: '/refund-policy', label: 'Shipping & Refund Policy' },
  { to: '/prohibited-items', label: 'Prohibited Items' },
]

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '')

function LegalPage({ title, intro, sections }: { title: string; intro: string; sections: Section[] }) {
  useEffect(() => {
    const old = document.title
    document.title = `${title} · ${COMPANY.name}`
    window.scrollTo(0, 0)
    return () => { document.title = old }
  }, [title])

  return (
    <main className="bg-slate-50">
      <div className="mx-auto max-w-3xl px-6 py-12 sm:py-16">
        <p className="text-xs font-semibold uppercase tracking-widest text-brand-600">Legal</p>
        <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">{title}</h1>
        <p className="mt-2 text-sm text-slate-500">Last updated {COMPANY.updated}</p>
        <p className="mt-5 leading-relaxed text-slate-700">{intro}</p>

        <nav aria-label="On this page" className="mt-8 rounded-2xl border border-slate-200 bg-white p-5">
          <p className="text-xs font-semibold uppercase tracking-widest text-slate-400">On this page</p>
          <ol className="mt-3 grid gap-x-6 gap-y-1.5 text-sm sm:grid-cols-2">
            {sections.map((s, i) => (
              <li key={s.title}>
                <a href={`#${slug(s.title)}`} className="text-slate-600 hover:text-brand-700 hover:underline underline-offset-4">{i + 1}. {s.title}</a>
              </li>
            ))}
          </ol>
        </nav>

        <div className="mt-10 space-y-9">
          {sections.map((s, i) => (
            <section key={s.title} id={slug(s.title)} className="scroll-mt-24">
              <h2 className="text-lg font-semibold text-ink">{i + 1}. {s.title}</h2>
              <div className="mt-3 space-y-3 leading-relaxed text-slate-700">
                {s.blocks.map((b, j) => Array.isArray(b)
                  ? <ul key={j} className="list-disc space-y-1.5 pl-5 marker:text-slate-400">{b.map((li) => <li key={li}>{li}</li>)}</ul>
                  : <p key={j}>{b}</p>)}
              </div>
            </section>
          ))}
        </div>

        <div className="mt-12 rounded-2xl border border-slate-200 bg-white p-5 text-sm text-slate-600">
          <p className="font-semibold text-ink">Questions?</p>
          <p className="mt-1">
            Call <a href={`tel:${COMPANY.phone}`} className="font-semibold text-brand-700 hover:underline">{COMPANY.phone}</a> ({COMPANY.hours}) or email {COMPANY.email}.
          </p>
        </div>

        <nav aria-label="Other legal pages" className="mt-8 flex flex-wrap gap-x-5 gap-y-2 text-sm">
          {PAGES.filter((p) => p.label !== title).map((p) => (
            <Link key={p.to} to={p.to} className="text-slate-500 hover:text-brand-700 hover:underline underline-offset-4">{p.label}</Link>
          ))}
        </nav>
      </div>
    </main>
  )
}

// ───────────────────────── Privacy Policy ─────────────────────────

export function PrivacyPolicy() {
  return (
    <LegalPage
      title="Privacy Policy"
      intro={`This policy explains what personal information ${COMPANY.name} collects when you book, send, receive or track a shipment, how we use it, and the choices you have. It follows the Information Technology Act, 2000 and the Digital Personal Data Protection Act, 2023.`}
      sections={[
        { title: 'Who we are', blocks: [
          `${COMPANY.name} (“we”, “us”) is a cargo and delivery service for businesses and individuals across India. Our registered office is at ${COMPANY.address}.`,
        ] },
        { title: 'What we collect', blocks: [
          'To carry a shipment we need information about the sender, the receiver and the goods:',
          [
            'Names, phone numbers, addresses, cities and PIN codes of the sender and receiver.',
            'Company name and GSTIN, where you want a tax invoice.',
            'Shipment details: description of goods, number of boxes, weight, declared value, invoice number and e-way bill details.',
            'Payment details: amount, payment mode (Paid, To Pay, COD), payment method and reference number. We do not store your card or bank login details.',
            'Tracking and delivery records: status updates, locations, time of delivery and the name of the person who received the parcel.',
            'Messages you send us, such as calls to our support number or enquiries.',
          ],
          'Our staff also have sign-in accounts. For them we hold a name, login details and a record of the actions they take in the system.',
        ] },
        { title: 'How we use it', blocks: [
          [
            'To pick up, move, track and deliver your shipment.',
            'To prepare receipts, labels, invoices and cash-on-delivery records.',
            'To contact the sender or receiver about pickup, delivery, payment or a problem with the shipment.',
            'To handle claims, complaints and refunds.',
            'To meet tax, accounting and legal obligations and to prevent fraud and misuse.',
            'To improve the service, using summarised information that does not identify you.',
          ],
          'We do not sell your personal information and we do not use it for third-party advertising.',
        ] },
        { title: 'Who we share it with', blocks: [
          'We share information only as far as needed to do the job:',
          [
            'Transport and delivery partners, airlines, handling agents and local delivery staff who carry or deliver the shipment.',
            'Service providers who host our systems and store our data, under confidentiality terms.',
            'Banks and payment providers, when you pay or when we remit a COD amount.',
            'Government and law-enforcement authorities, courts and regulators, where the law requires it.',
          ],
        ] },
        { title: 'Public tracking', blocks: [
          'Anyone who has a shipment’s AWB number can see its tracking updates on our website. Please share your AWB number only with people you want to see this. Tracking shows shipment progress; it is not meant to show contact details.',
        ] },
        { title: 'How long we keep it', blocks: [
          'We keep shipment, invoice and payment records for as long as needed to provide the service, to resolve claims and disputes, and to meet tax, accounting and legal record-keeping rules. After that we delete the information or make it anonymous.',
        ] },
        { title: 'Security', blocks: [
          'Our systems use access controls, encrypted connections and role-based staff access. No system is completely secure, so we cannot guarantee absolute security. If a breach affects your personal data, we will tell you and the authorities as the law requires.',
        ] },
        { title: 'Your rights', blocks: [
          'Under the Digital Personal Data Protection Act, 2023 you may:',
          [
            'Ask for a summary of the personal data we hold about you and who we have shared it with.',
            'Ask us to correct inaccurate or incomplete data.',
            'Ask us to erase your data, unless we must keep it by law (for example tax records or an open claim).',
            'Withdraw your consent. This may mean we can no longer carry or deliver your shipment.',
            'Make a complaint about how we handle your data.',
          ],
          `To use any of these rights, contact us as set out below. If we do not resolve your complaint, you may approach the Data Protection Board of India.`,
        ] },
        { title: 'Children', blocks: [
          'Our service is for adults and businesses. We do not knowingly collect personal data from children under 18 without a parent or guardian’s consent.',
        ] },
        { title: 'Cookies and local storage', blocks: [
          'Our website uses only the browser storage needed to keep staff signed in and to make pages load faster. We do not use advertising cookies.',
        ] },
        { title: 'Changes to this policy', blocks: [
          'We may update this policy from time to time. The date at the top shows when it last changed. If a change is significant, we will say so on our website.',
        ] },
        { title: 'Contact and grievances', blocks: [
          `For privacy questions or complaints, contact the Grievance Officer at ${COMPANY.name}, ${COMPANY.address}. Email: ${COMPANY.email}. Phone: ${COMPANY.phone} (${COMPANY.hours}). We aim to reply within 7 working days.`,
        ] },
      ]}
    />
  )
}

// ───────────────────────── Terms of Service ─────────────────────────

export function TermsOfService() {
  return (
    <LegalPage
      title="Terms of Service"
      intro={`These terms apply to every booking made with ${COMPANY.name}. By booking a shipment, or by handing us goods to carry, you agree to them. Please read them together with our Shipping & Refund Policy and Prohibited Items list.`}
      sections={[
        { title: 'Our service', blocks: [
          'We collect goods from a sender (or accept them at our office), carry them in bags and boxes by the transport mode shown on the booking, and deliver them to the receiver. We give each booking an AWB number so it can be tracked.',
          'In these terms, “you” means the person or business making the booking and the sender, and the receiver where the context requires.',
        ] },
        { title: 'Making a booking', blocks: [
          [
            'You must give correct sender and receiver names, phone numbers, addresses and PIN codes. We are not responsible for delay or non-delivery caused by wrong or incomplete details.',
            'You must describe the goods truthfully, including their nature, number of boxes, weight and value.',
            'A booking is confirmed when we issue an AWB number and receipt.',
            'You confirm you are entitled to send the goods and that they are legal to carry.',
          ],
        ] },
        { title: 'Charges and payment', blocks: [
          [
            'Freight is charged on the higher of the actual weight and the chargeable (volumetric) weight, plus any pickup, delivery, packing or handling charges shown on the booking, and GST where applicable.',
            'A booking made quickly may carry an estimate. The estimate becomes final only when we weigh the goods and finalise the invoice. The final invoice may be higher or lower than the estimate.',
            'Paid: the sender pays at booking. To Pay: the receiver pays the freight on delivery. COD: we also collect the goods value from the receiver on delivery and pass it to the sender, as set out in our Shipping & Refund Policy. COD amounts are separate from freight.',
            'If freight is unpaid, we may hold delivery until it is paid. The sender remains responsible for freight if the receiver refuses to pay.',
          ],
        ] },
        { title: 'Packing and declarations', blocks: [
          'The sender must pack goods so they can withstand normal handling and road or air transport. We may refuse goods that are not packed adequately, or accept them “at sender’s risk”.',
          'You must not send anything on our Prohibited Items list. For goods above the value that requires an e-way bill under GST law, the sender must give a valid invoice and e-way bill.',
        ] },
        { title: 'Inspection', blocks: [
          'We may open and inspect any shipment, in the presence of staff, to check that its contents match the booking and are lawful. We may also hand a shipment to the authorities if the law requires.',
        ] },
        { title: 'Delivery', blocks: [
          [
            'We try to deliver to the address on the booking. We may deliver to the receiver, or to another person at that address who accepts it on the receiver’s behalf.',
            'If delivery fails (receiver not available, wrong address, refusal, or unpaid charges), we will contact the sender and receiver. After reasonable attempts the shipment may be held at our warehouse or returned to the sender (RTO), and the sender pays the return freight.',
            'If a shipment stays unclaimed for 30 days after we notify you, we may dispose of it as the law allows to recover our charges.',
          ],
        ] },
        { title: 'Delivery times', blocks: [
          'Any delivery time we give is an estimate, not a guarantee. Delays can arise from weather, road or flight disruption, strikes, government action, festivals, incorrect details or other events beyond our control. We are not liable for delay caused by such events.',
        ] },
        { title: 'Our liability', blocks: [
          [
            'We carry goods as a common carrier and our liability is governed by the Carriage by Road Act, 2007 and other applicable law.',
            'If you have not declared the value of the goods in writing and paid any extra charge for it, our liability for loss or damage is limited to the maximum permitted by law, which is based on the freight charged.',
            'If you declare the value in writing at booking, our liability is limited to the declared value or the actual loss, whichever is lower.',
            'We are not liable for loss or damage caused by inadequate packing, by the nature or a hidden defect of the goods, by wrong or false declarations, by prohibited items, by an act of the sender or receiver, or by events beyond our reasonable control.',
            'We are not liable for indirect or consequential loss such as lost profit, lost business or loss of opportunity.',
          ],
          'How to make a claim is described in our Shipping & Refund Policy.',
        ] },
        { title: 'Our right to hold goods', blocks: [
          'We may keep goods until all freight and other charges owed on them are paid. Where the law allows, we may recover unpaid charges from the sale of unclaimed goods after notice.',
        ] },
        { title: 'Tracking information', blocks: [
          'Tracking updates are provided for convenience and may lag behind the real position of the shipment.',
        ] },
        { title: 'Your responsibility for goods and data', blocks: [
          'You are responsible for the accuracy of the information you give us and for any loss we suffer, including fines or penalties imposed by authorities, because of false declarations or prohibited goods. You confirm that you have the right to share the personal details of the receiver with us for delivery.',
        ] },
        { title: 'Governing law and disputes', blocks: [
          `These terms are governed by the laws of India. Disputes are subject to the exclusive jurisdiction of the ${COMPANY.court}. We encourage you to contact us first so we can try to resolve the matter.`,
        ] },
        { title: 'Changes and contact', blocks: [
          `We may change these terms from time to time. The terms in force on the date of your booking apply to that booking. For any question, contact ${COMPANY.name} at ${COMPANY.address}, ${COMPANY.email}, or ${COMPANY.phone}.`,
        ] },
      ]}
    />
  )
}

// ───────────────────────── Shipping & Refund Policy ─────────────────────────

export function ShippingRefundPolicy() {
  return (
    <LegalPage
      title="Shipping & Refund Policy"
      intro="This policy explains how pickups, delivery, cash on delivery, cancellations, refunds and claims work."
      sections={[
        { title: 'Pickup and drop-off', blocks: [
          'You can ask for pickup at the time of booking or bring goods to our office. For pickup, someone must be present at the address to hand over the goods. Pickup charges, where they apply, are shown on the booking.',
        ] },
        { title: 'Shipping and delivery', blocks: [
          [
            'Goods travel in sealed bags with other shipments. Tracking shows the bag’s journey and the shipment’s own status after the bag reaches the destination warehouse.',
            'Delivery times are estimates. See the Terms of Service for what can cause delay.',
            'We attempt delivery to the address on the booking. If a receiver is not reachable, we will call the number given and may make further attempts.',
            'If delivery cannot be completed, the shipment may be held or returned to the sender at the sender’s cost.',
          ],
        ] },
        { title: 'Charges and weight', blocks: [
          'Freight is charged on the higher of the actual weight and the chargeable (volumetric) weight. A booking marked as an estimate is finalised after weighing. If the final amount differs, you pay or receive the difference.',
        ] },
        { title: 'Cash on delivery (COD)', blocks: [
          [
            'For COD bookings, the receiver pays the goods value to our delivery staff, in addition to any freight due.',
            'We pass the collected COD amount to the sender within 7 working days after delivery, by bank transfer to the account the sender has given us.',
            'If the receiver refuses the goods, no COD amount is collected and the sender is liable for the freight, including the return freight.',
          ],
        ] },
        { title: 'Cancelling a booking', blocks: [
          [
            'Before pickup or before the goods are bagged: you can cancel, and any advance payment is refunded after deducting any pickup charge already incurred.',
            'After the goods are bagged or dispatched: you can ask us to stop or return the shipment, but freight for the service already provided is not refundable. Return freight applies.',
            'To cancel, call us with your AWB number.',
          ],
        ] },
        { title: 'When you get a refund', blocks: [
          [
            'You were charged more than the final invoice amount, or charged twice.',
            'We cancelled the booking or could not pick up your goods.',
            'Your shipment is lost and a claim is approved (see below), in which case the freight you paid is refunded along with any compensation due.',
          ],
          'We do not refund freight where the delay or failure arises from wrong details, an unreachable receiver, a refusal to accept, a prohibited item or events beyond our control.',
        ] },
        { title: 'How refunds are paid', blocks: [
          'Approved refunds are paid by the same method you used (or by bank transfer where that is not possible) within 7 to 10 working days of approval.',
        ] },
        { title: 'Damaged, short or lost shipments', blocks: [
          [
            'Damage or shortage: tell us within 3 days of delivery. Keep the goods and packing, and send photographs of the boxes and the contents.',
            'Loss: if a shipment has not been delivered 30 days after booking, you may ask us to treat it as lost.',
            'Send your AWB number, invoice or proof of the value of the goods, and photographs where relevant to our support number or email.',
            'We will investigate and tell you our decision within 30 days of receiving your documents.',
            'Compensation is limited as described in our Terms of Service, and depends on whether you declared the value at booking.',
          ],
        ] },
        { title: 'Contact', blocks: [
          `For any question about shipping, refunds or a claim, call ${COMPANY.phone} (${COMPANY.hours}) or email ${COMPANY.email}.`,
        ] },
      ]}
    />
  )
}

// ───────────────────────── Prohibited Items ─────────────────────────

export function ProhibitedItems() {
  return (
    <LegalPage
      title="Prohibited Items"
      intro="For the safety of people, vehicles and other customers’ goods, and to follow the law, there are things we cannot carry. If you are unsure about an item, ask us before you book."
      sections={[
        { title: 'Items we never carry', blocks: [
          [
            'Explosives, fireworks, ammunition and flammable or compressed gases.',
            'Firearms, weapons and their parts, unless carried under a valid licence and our written approval.',
            'Narcotic drugs, psychotropic substances and any other illegal goods.',
            'Hazardous, toxic, radioactive, corrosive or infectious materials.',
            'Petrol, diesel and other fuels, matches and lighters.',
            'Live animals, birds, plants with soil, and human or animal remains.',
            'Cash, currency notes, coins, negotiable instruments and lottery tickets.',
            'Counterfeit, stolen or pirated goods.',
            'Obscene or unlawful material.',
            'Any item whose carriage is banned by law or by the state it travels to or from.',
          ],
        ] },
        { title: 'Items carried only with conditions', blocks: [
          'These items need our approval before booking, careful packing and, in some cases, extra documents:',
          [
            'Perishable and temperature-sensitive goods, including food, medicines and cold-chain items. We do not guarantee condition on arrival.',
            'Liquids, glass and fragile items, which must be packed securely and marked fragile.',
            'Batteries, power banks and electronics with lithium cells, which may be restricted by air.',
            'Gold, silver, jewellery, precious stones, antiques and artwork. These must be declared with their value and may be carried only at an agreed value.',
            'Alcohol, tobacco and similar goods, where state law allows their movement and with the proper permits.',
            'Medicines requiring a prescription, with the prescription.',
            'Personal and household effects, which must be listed.',
          ],
        ] },
        { title: 'Documents we may ask for', blocks: [
          [
            'A valid invoice for commercial goods.',
            'An e-way bill, where GST rules require it for the value or kind of goods.',
            'A licence, permit or approval for regulated goods.',
            'Identity proof of the sender where required by law.',
          ],
        ] },
        { title: 'Our right to refuse and inspect', blocks: [
          'We may open and inspect any shipment, and may refuse, hold or hand over to the authorities any shipment that contains, or that we reasonably believe contains, a prohibited item. We will not be responsible for loss caused by such action.',
        ] },
        { title: 'If you send a prohibited item', blocks: [
          [
            'The shipment may be stopped and no refund will be given.',
            'You will pay all costs we incur, including storage, return and any fine or penalty.',
            'You are responsible for any damage or injury the item causes.',
            'We may report the matter to the authorities.',
          ],
        ] },
      ]}
    />
  )
}