import type { Metadata } from "next";
import Script from "next/script";

export const metadata: Metadata = { title: "Arya Academy — JEE & NEET coaching, Jaipur (demo site)", robots: { index: false } };

/**
 * A stand-in for a client's own website, to show the widget in place. Everything here is fictional;
 * the only Pramaan code is the one script tag at the bottom, exactly what a business would paste.
 */
export default function SampleSite() {
  return (
    <div className="site">
      <div className="site__demo">Demo website for a fictional institute · the chat button in the corner is Pramaan</div>
      <header className="site__nav">
        <b className="site__logo">ARYA ACADEMY</b>
        <nav>
          <a href="#courses">Courses</a>
          <a href="#results">Results</a>
          <a href="#contact">Contact</a>
        </nav>
      </header>
      <section className="site__hero">
        <p className="site__kicker">Jaipur · Malviya Nagar &amp; Vaishali Nagar</p>
        <h1>Crack JEE &amp; NEET with Jaipur&apos;s most focused classrooms.</h1>
        <p>Batches of at most 60 students. Weekly tests every Sunday. Doubt sessions every day after class.</p>
        <a className="site__cta" href="#courses">
          Admissions open for 2027–28
        </a>
      </section>
      <section className="site__cards" id="courses">
        {[
          ["JEE Two-Year", "For students entering Class 11"],
          ["NEET Two-Year", "For students entering Class 11"],
          ["One-Year & Repeater", "JEE and NEET, for Class 12 and passed-out students"],
          ["Foundation", "Class 9 and 10"],
        ].map(([t, d]) => (
          <div key={t} className="site__card">
            <b>{t}</b>
            <span>{d}</span>
          </div>
        ))}
      </section>
      <section className="site__band" id="results">
        <div>
          <b>41</b>
          <span>JEE Advanced qualifiers in 2026</span>
        </div>
        <div>
          <b>63</b>
          <span>students above 600 in NEET-UG 2026</span>
        </div>
      </section>
      <footer className="site__foot" id="contact">
        Arya Academy · Lotus Plaza, Malviya Nagar, Jaipur · +91 90000 00000 (demo)
      </footer>

      {/* ↓ the one line a business adds to its website */}
      <Script src="/widget.js" data-business="arya" data-label="Fees, batches, refunds? Ask us" strategy="afterInteractive" />
    </div>
  );
}
