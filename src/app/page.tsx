import Link from "next/link";

export default function Home() {
  return (
    <div className="landing">
      <nav className="landing__nav">
        <span className="logo">
          <span className="logo__mark">P</span> Pramaan
        </span>
        <Link href="/dashboard/arya" className="btn btn--ghost">
          Owner dashboard
        </Link>
      </nav>

      <section className="hero">
        <div>
          <div className="eyebrow">Pramaan · प्रमाण · proof</div>
          <h1 className="hero__title">
            An assistant that answers <em>with proof</em>, or not at all.
          </h1>
          <p className="hero__lede">
            Pramaan answers your customers on your website and WhatsApp using only your own documents: fee lists, policies, FAQs. Every answer links to
            the exact line it came from. If the answer isn&apos;t in your documents, it says so and passes the question to you.
          </p>
          <div className="hero__ctas">
            <Link href="/demo/arya" className="btn btn--primary">
              Try the live demo →
            </Link>
            <Link href="/dashboard/arya" className="btn btn--ghost">
              See the owner&apos;s side
            </Link>
          </div>
        </div>

        <div className="hero__card" aria-label="Example answer">
          <div className="msg msg--me" style={{ marginLeft: "auto", width: "fit-content" }}>
            JEE 2-year course ki fees kitni hai?
          </div>
          <div className="msg msg--bot" style={{ marginTop: 12, maxWidth: "100%" }}>
            <div className="msg__text">
              JEE Two-Year Programme ki fees Rs. 1,20,000 hai, poore do saal ke liye.<span className="cite">1</span> Aap ise 4 instalments mein bhi de sakte
              hain.<span className="cite">2</span>
            </div>
            <div className="sources">
              <span className="source">
                <span className="source__n">1</span>
                <span className="source__title">Fee Structure 2027–28 · page 1</span>
                <span className="source__go">See proof →</span>
              </span>
              <span className="source">
                <span className="source__n">2</span>
                <span className="source__title">Fee Structure 2027–28 · page 2</span>
                <span className="source__go">See proof →</span>
              </span>
            </div>
            <div className="verified">✓ Every figure checked against the 2 sources</div>
          </div>
          <div className="msg msg--me" style={{ marginLeft: "auto", width: "fit-content", marginTop: 12 }}>
            Hostel ka kharcha?
          </div>
          <div className="msg msg--bot msg--held" style={{ marginTop: 12, maxWidth: "100%" }}>
            Ye jaankari humare documents mein nahi hai. Maine aapka sawaal team ko bhej diya hai.
          </div>
        </div>
      </section>

      <section className="points">
        <div className="point">
          <div className="point__num">1</div>
          <h3>Only your documents</h3>
          <p>Upload PDFs and Word files. The assistant never uses outside knowledge about how businesses like yours usually work.</p>
        </div>
        <div className="point">
          <div className="point__num">2</div>
          <h3>Proof, checked by code</h3>
          <p>Every answer quotes its source. Before it is sent, code checks each quote and every fee, date and number against your file.</p>
        </div>
        <div className="point">
          <div className="point__num">3</div>
          <h3>&ldquo;I don&apos;t know&rdquo; is allowed</h3>
          <p>Questions your documents don&apos;t answer go to your inbox instead of getting a made-up reply. Answer once, and it knows next time.</p>
        </div>
      </section>
    </div>
  );
}
