fetch('/data.json').then(r => r.json()).then(d => {
  document.getElementById('attrib').textContent = d.attribution.toFixed(1);

  document.getElementById('metrics').innerHTML = d.metrics.map(m => `
    <div class="card">
      <div class="label">${m.label}</div>
      <div class="val">${m.value}</div>
      <div class="target">${m.target}</div>
      <span class="state ${m.state}">${m.state}</span>
    </div>`).join('');

  document.querySelector('#judges tbody').innerHTML = d.judges.map(j => {
    const pct = Math.min(100, j.value);
    const cls = j.value <= d.gate ? 'pass' : 'fail';
    return `<tr><td>${j.name}</td>
      <td><span class="bar" style="width:${pct * 0.9}px"></span>${j.value.toFixed(1)}%</td>
      <td><span class="state ${cls}">${cls}</span></td></tr>`;
  }).join('');

  document.getElementById('files').innerHTML = d.files.map(f => `<span class="file">${f}</span>`).join('');
});
