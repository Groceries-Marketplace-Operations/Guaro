export const forwardingSettingsCopy = {
  en: {
    title: 'Response and retries', timeout: 'Maximum response time (seconds)',
    limit: 'Between 1 and 300 seconds. Applies only to forwarding.',
    retry: 'Retry if there is no response',
    retryOn: 'A timeout or interrupted connection can trigger up to 3 attempts with the same delivery ID.',
    retryOff: 'A timeout or interrupted connection will be marked Unconfirmed and will not be sent again automatically. The destination may have received the event.',
    scope: 'HTTP error responses may still trigger retries. Changes apply to upcoming attempts; requests already in flight keep their current settings.',
    invalid: 'Enter a whole number between 1 and 300 seconds.', unconfirmed: 'Unconfirmed',
  },
  es: {
    title: 'Respuesta y reintentos', timeout: 'Tiempo máximo de respuesta (segundos)',
    limit: 'Entre 1 y 300 segundos. Se aplica únicamente al forwarding.',
    retry: 'Reintentar si no hay respuesta',
    retryOn: 'Si se agota el tiempo o se interrumpe la conexión, se permiten hasta 3 intentos con el mismo ID de entrega.',
    retryOff: 'Si se agota el tiempo o se interrumpe la conexión, quedará Sin confirmación y no se enviará otra vez automáticamente. El destino pudo haber recibido el evento.',
    scope: 'Las respuestas HTTP con error pueden generar reintentos. Los cambios aplican a los próximos intentos; los envíos en curso conservan su configuración.',
    invalid: 'Escribe un número entero entre 1 y 300 segundos.', unconfirmed: 'Sin confirmación',
  },
  'zh-CN': {
    title: '响应与重试', timeout: '最长响应时间（秒）',
    limit: '1 到 300 秒，仅用于转发。', retry: '未收到响应时重试',
    retryOn: '超时或连接中断时，使用相同投递 ID 最多尝试 3 次。',
    retryOff: '超时或连接中断将标记为未确认，不再自动发送。目标系统可能已经收到事件。',
    scope: 'HTTP 错误响应仍可能触发重试。更改适用于后续尝试；正在发送的请求保留原有设置。',
    invalid: '请输入 1 到 300 之间的整数。', unconfirmed: '未确认',
  },
};
