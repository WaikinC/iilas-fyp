import {useId,useState} from 'react';

const receipt = {reference:'DEMO-RECEIPT-01',product:'Packing cartons',quantity:10};

async function receiptHash(quantity:number) {
  const content = JSON.stringify({...receipt,quantity});
  const bytes = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(content));
  return Array.from(new Uint8Array(bytes),byte=>byte.toString(16).padStart(2,'0')).join('');
}

export default function IntegrityHashDemo() {
  const heading = useId();
  const [quantity,setQuantity] = useState(receipt.quantity);
  const [comparison,setComparison] = useState<{baseline:string;calculated:string}|null>(null);
  const [checking,setChecking] = useState(false);
  const [error,setError] = useState('');
  const matched = comparison?.baseline===comparison?.calculated;

  function changeQuantity() {
    setQuantity(quantity===receipt.quantity?12:receipt.quantity);
    setComparison(null);
    setError('');
  }

  async function checkSample() {
    setChecking(true);
    setError('');
    try {
      const [baseline,calculated] = await Promise.all([
        receiptHash(receipt.quantity),receiptHash(quantity),
      ]);
      setComparison({baseline,calculated});
    } catch {
      setError('This browser could not calculate the sample hash. Try again.');
    } finally {
      setChecking(false);
    }
  }

  return <section className="integrity-explainer" aria-labelledby={heading}>
    <h3 id={heading}>What Verified means</h3>
    <p>Verified means the data checked matches the SHA-256 fingerprint registered on the demo blockchain. The original record and files stay in IILAS storage. The check tells you whether the data matches its registered version. Whether the original entry was accurate is a separate question.</p>
    <details className="integrity-technical integrity-sample">
      <summary>Try a sample record</summary>
      <p>Check this fictional stock receipt, change its quantity, then check it again. The browser calculates both hashes locally. No wallet or saved records are involved.</p>
      <dl className="integrity-sample-facts">
        <div><dt>Sample receipt</dt><dd>{receipt.product}</dd></div>
        <div><dt>Original quantity</dt><dd>{receipt.quantity} units</dd></div>
        <div><dt>Current quantity</dt><dd>{quantity} units</dd></div>
      </dl>
      <div className="integrity-actions">
        <button className="primary navy" type="button" disabled={checking} onClick={()=>void checkSample()}>Check sample hash</button>
        <button className="integrity-secondary" type="button" disabled={checking} onClick={changeQuantity}>
          {quantity===receipt.quantity?'Change quantity to 12':'Restore quantity to 10'}
        </button>
      </div>
      <div className="integrity-sample-result" role="status">
        {checking?'Calculating sample hashes…':comparison?<><span className={`integrity-status integrity-status--${matched?'Verified':'Unmatched'}`}>{matched?'Verified':'Unmatched'}</span>
          <span>{matched?'The hashes match.':'The current quantity produces a different hash.'}</span></>:'Check the sample to compare its hashes.'}
      </div>
      {error&&<p className="integrity-feedback integrity-feedback--error" role="alert">{error}</p>}
      {comparison&&<dl className="integrity-sample-hashes">
        <div><dt>Original sample hash</dt><dd><code aria-label="Sample baseline hash">{comparison.baseline}</code></dd></div>
        <div><dt>Current sample hash</dt><dd><code aria-label="Sample calculated hash">{comparison.calculated}</code></dd></div>
      </dl>}
    </details>
  </section>;
}
