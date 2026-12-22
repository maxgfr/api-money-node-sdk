import axios, { Method } from 'axios'
import { createHmac } from 'crypto'

export interface IConfig {
  accessKey: string
  secretKey: string
  version: number
  mode: string
}

export class ApiMoney {
  accessKey: string
  secretKey: string
  version: number
  baseUrl: string

  constructor(config: IConfig) {
    this.accessKey = config.accessKey
    this.secretKey = config.secretKey
    this.version = config.version
    if (config.mode === 'prod') {
      this.baseUrl = 'https://emoney-services.w-ha.com/api/'
    } else {
      this.baseUrl = 'https://test-emoney-services.w-ha.com/api/'
    }
  }

  request(type: Method, endpoint: string, data?: any): { [key: string]: any } {
    return new Promise((resolve, reject) => {
      const ts = Math.floor(Date.now())
      // The signature covers the exact body that is sent, and nothing when there is no body
      const body = typeof data === 'string' ? data : JSON.stringify(data)
      const toSign = this.accessKey + ':' + ts + ':' + this.version + ':' + (body ?? '')
      const hash = createHmac('sha256', this.secretKey).update(toSign).digest('hex')
      axios
        .request({
          method: type,
          url: this.baseUrl + endpoint.replace(/^\/+/, ''),
          data: body,
          transformRequest: (payload) => payload,
          headers: {
            Authorization: `AUTH ${this.accessKey}:${ts}:${this.version}:${hash}`,
            'Content-type': 'application/json',
          },
        })
        .then((response) => resolve(response.data))
        // Without a response, as when the network fails, the error itself is all there is
        .catch((err) => reject(err.response ? err.response.data : err))
    })
  }
}
