// Mirrors the server's test-price rounding. No credentials or network calls.
export function previewPrice(costUsdt:number, marketRate:number, minRate:number, markupPercent:number, feePercent:number) {
    const values=[costUsdt,marketRate,minRate,markupPercent,feePercent];
    if (!values.every(Number.isFinite) || costUsdt<=0 || marketRate<=0 || minRate<1 || minRate>1000 || markupPercent<0 || markupPercent>100 || feePercent<0 || feePercent>30) return null;
    const base=costUsdt*Math.max(marketRate,minRate);
    const costMicros=Math.round(costUsdt*1_000_000), costKopecks=Math.ceil(base*100);
    const fee=feePercent/100;
    let price=Math.ceil(base*(1+markupPercent/100)/(1-fee));
    if (!Number.isSafeInteger(costMicros)||costMicros<1||!Number.isSafeInteger(costKopecks)||costKopecks<1||!Number.isSafeInteger(price*100)||price<1) return null;
    if (costKopecks+Math.ceil(price*fee*100)>price*100) price+=1;
    if (!Number.isSafeInteger(price*100)||!Number.isSafeInteger(Math.ceil(price*fee*100))) return null;
    return {price,margin:(price*100-costKopecks-Math.ceil(price*fee*100))/100};
}
