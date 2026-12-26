import { useSEO } from '../hooks/useSEO'
import PageHeader from '../components/PageHeader'
import '../styles/pages/About.css'

export default function About() {
  useSEO({
    title: 'About Rootbook',
    description: 'What Rootbook is, where your notes are kept, and how to use its tools responsibly.',
  })

  return (
    <div className="tool-page about-page">
      <PageHeader
        kicker="About"
        title="About Rootbook"
        subtitle="A notebook for security work, with the tools built into the notes."
      />

      <div className="tool-container about-layout">
        <section className="info-box">
          <h2>What is in it</h2>
          <ul className="about-list">
            <li><strong>Notes:</strong> write in Markdown, link notes to each other, and run tools inside them</li>
            <li><strong>Flows:</strong> start a note with a checklist for a type of test, with guidance beside it</li>
            <li><strong>Skills:</strong> short checklists for single techniques</li>
            <li><strong>Tools:</strong> decoders, formatters, analyzers and payload lists</li>
            <li><strong>Tool guides:</strong> example commands for programs such as Nmap, ffuf and Burp Suite</li>
          </ul>
        </section>

        <section className="info-box">
          <h2>Where your notes are</h2>
          <ul className="about-list">
            <li>Notes are kept in this browser, on this device, unless you choose to keep them on your home server</li>
            <li>The tools run in your browser and send nothing to other companies</li>
            <li>There is no tracking</li>
            <li>Clearing the browser&apos;s data also clears notes kept in it, so make backups</li>
          </ul>
        </section>

        <section className="info-box">
          <h2>Use it with permission</h2>
          <p>
            Payloads and checklists are for systems you own or have written permission to test. Warnings mark the ones that can change data, slow a system down or show secrets.
          </p>
          <p>
            Payloads never name someone else&apos;s address. Where one needs to call back, it shows {'{CALLBACK_HOST}'} until you enter your own.
          </p>
        </section>
      </div>
    </div>
  )
}
