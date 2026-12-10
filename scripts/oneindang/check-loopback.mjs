import net from 'node:net'

// These IANA documentation addresses must be rejected locally, not merely time out.
for (const host of ['192.0.2.1', '2001:db8::1']) {
  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host, port: 443 })
    socket.setTimeout(1500, () => {
      socket.destroy()
      reject(new Error('Exercise sandbox did not reject a non-loopback socket'))
    })
    socket.once('connect', () => {
      socket.destroy()
      reject(new Error('Exercise network is not restricted to loopback'))
    })
    socket.once('error', error => {
      if (error.code === 'EPERM' || error.code === 'EACCES') resolve()
      else reject(new Error(`Expected a sandbox denial, received ${error.code}`))
    })
  })
}

const server = net.createServer(socket => socket.end('loopback'))
await new Promise((resolve, reject) => {
  server.once('error', reject)
  server.listen(0, '127.0.0.1', resolve)
})
try {
  await new Promise((resolve, reject) => {
    const socket = net.createConnection({ host: '127.0.0.1', port: server.address().port })
    socket.once('error', reject)
    socket.setTimeout(1500, () => { socket.destroy(); reject(new Error('No local sandbox connection')) })
    socket.once('data', bytes => bytes.toString() === 'loopback' ? resolve() : reject(new Error('Invalid local sandbox response')))
  })
} finally {
  server.close()
}
console.log('Exercise sandbox allows loopback and rejects non-loopback IPv4 and IPv6 before service startup.')
