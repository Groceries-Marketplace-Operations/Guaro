import type { Lang } from '../../i18n';

// Workbook headers and accepted values stay in English so they can be copied into Excel.
const translations = new Map<string, [string, string]>([
  ['Use the Hours sheet and keep the eight headers in row 7. Only Examples and Completed example may accompany it.', ['Usa la hoja «Hours» y conserva los ocho encabezados en la fila 7. Solo puedes incluir también «Examples» y «Completed example».', '请在“Hours”工作表填写数据，保留第 7 行的八个列名。其他工作表仅允许“Examples”和“Completed example”。']],
  ['Use up to 20,000 rows in the original template.', ['Usa la plantilla original con un máximo de 20,000 filas.', '请使用原始模板，最多填写 20,000 行。']],
  ['Use up to 20,000 rows.', ['Usa la plantilla original con un máximo de 20,000 filas.', '请使用原始模板，最多填写 20,000 行。']],
  ['Keep all data in columns B through I.', ['Escribe los datos únicamente en las columnas B a I.', '仅在 B 至 I 列填写数据。']],
  ['Remove the second shift if the store has no changes.', ['Borra el segundo turno si la tienda no tiene cambios.', '如果门店营业时间没有变动，请清空“Second shift”。']],
  ['Enter the full Brand ID as text.', ['Ingresa el «Brand ID» completo como texto.', '请以文本格式输入完整的“Brand ID”。']],
  ['Paste the full Brand ID as text.', ['Ingresa el «Brand ID» completo como texto.', '请以文本格式输入完整的“Brand ID”。']],
  ['Enter Brand Name or Brand ID when using ALL.', ['Para usar «ALL», indica el nombre de la marca en «Brand Name» o su identificador en «Brand ID».', '使用“ALL”时，请填写品牌名称“Brand Name”或品牌编号“Brand ID”。']],
  ['Enter the Brand Name or Brand ID to use ALL.', ['Para usar «ALL», indica el nombre de la marca en «Brand Name» o su identificador en «Brand ID».', '使用“ALL”时，请填写品牌名称“Brand Name”或品牌编号“Brand ID”。']],
  ['Use a Brand Name or Brand ID with ALL.', ['Para usar «ALL», indica el nombre de la marca en «Brand Name» o su identificador en «Brand ID».', '使用“ALL”时，请填写品牌名称“Brand Name”或品牌编号“Brand ID”。']],
  ['Leave Store Name empty for ALL.', ['Si usas «ALL», deja «Store Name» en blanco.', '使用“ALL”时，请将“Store Name”留空。']],
  ['Leave Store Name blank when using ALL.', ['Si usas «ALL», deja «Store Name» en blanco.', '使用“ALL”时，请将“Store Name”留空。']],
  ['Use a 19-digit Shop ID as text, or ALL for every store in the brand.', ['Ingresa los 19 dígitos del «Shop ID» como texto o escribe «ALL» para toda la marca.', '请以文本格式输入 19 位“Shop ID”，或填写“ALL”以选择该品牌的所有门店。']],
  ['Enter the 19-digit Shop ID as text, or ALL for the entire brand.', ['Ingresa los 19 dígitos del «Shop ID» como texto o escribe «ALL» para toda la marca.', '请以文本格式输入 19 位“Shop ID”，或填写“ALL”以选择该品牌的所有门店。']],
  ['Enter a 19-digit Shop ID or ALL for the whole brand.', ['Ingresa los 19 dígitos del «Shop ID» como texto o escribe «ALL» para toda la marca.', '请以文本格式输入 19 位“Shop ID”，或填写“ALL”以选择该品牌的所有门店。']],
  ['Enter 08:00-18:00, Closed or Open 24 hours. Use No change to skip this row.', ['Escribe un horario como 08:00-18:00, «Closed» u «Open 24 hours». Para omitir la fila, usa «No change».', '请填写如 08:00-18:00 的时段、“Closed”（休息）或“Open 24 hours”（全天营业）。填写“No change”可跳过该行。']],
  ['Use a separate time range that does not overlap the first shift. Clear it for a closed or 24-hour day.', ['El segundo turno no debe coincidir con el primero. Déjalo en blanco si la tienda cierra o abre las 24 horas.', '第二个时段不能与第一个时段重叠。全天休息或全天营业时，请将“Second shift”留空。']],
  ['Keep weekdays and calendar dates on separate rows.', ['Escribe los días de la semana y las fechas en filas separadas.', '请将星期和具体日期分行填写。']],
  ['Enter weekdays in Monday-to-Sunday order. Split a range that crosses Sunday into two rows.', ['Usa el orden de lunes a domingo. Si el periodo pasa de domingo a lunes, divídelo en dos filas.', '请按周一至周日的顺序填写。跨周的时段请分两行填写。']],
  ['Enter a weekday such as Monday, or a date such as 2030-06-01.', ['Ingresa un día de la semana como «Monday» o una fecha como 2030-06-01.', '请输入英文星期名（如 Monday）或日期（如 2030-06-01）。']],
  ['Enter at least one change on the Hours sheet.', ['Ingresa al menos un cambio en la hoja «Hours».', '请在“Hours”工作表中至少填写一项变更。']],
  ['Paste plain text. Keep all ID digits and avoid formulas.', ['Pega los datos como texto sin formato. Conserva todos los dígitos de los identificadores y evita las fórmulas.', '请粘贴纯文本，保留编号的所有数字，避免使用公式。']],
  ['Use plain text. Keep all ID digits and avoid formulas.', ['Pega los datos como texto sin formato. Conserva todos los dígitos de los identificadores y evita las fórmulas.', '请粘贴纯文本，保留编号的所有数字，避免使用公式。']],
  ['Enter a valid Excel date or use YYYY-MM-DD.', ['Ingresa una fecha válida de Excel o usa el formato YYYY-MM-DD.', '请输入有效的 Excel 日期，或使用 YYYY-MM-DD 格式。']],
  ['Start Date is in the past. Check the year.', ['La fecha de «Start Date» ya pasó. Revisa el año.', '“Start Date”早于今天，请核对年份。']],
  ['End Date must be on or after Start Date.', ['«End Date» debe ser igual o posterior a «Start Date».', '“End Date”不能早于“Start Date”。']],
  ['From is in the past. Check the year.', ['La fecha de «From» ya pasó. Revisa el año.', '“From”早于今天，请核对年份。']],
  ['To must be on or after From.', ['La fecha de «To» debe ser igual o posterior a la de «From».', '“To”不能早于“From”。']],
  ['Use up to 366 days per store in one file.', ['Cada archivo admite hasta 366 días por tienda.', '每个文件中每家门店最多可填写 366 天。']],
  ['Hours are too long.', ['El texto del horario es demasiado largo.', '营业时间文本过长。']],
  ['Overlapping shifts or overnight hours. Use 24:00 for midnight.', ['Los turnos se superponen o cruzan la medianoche. Usa 24:00 para indicar el final del día.', '营业时段重叠或跨越午夜。请用 24:00 表示当天结束。']],
  ['Invalid time', ['Hora no válida.', '时间无效。']],
  ['Include hours and minutes only', ['Indica solo horas y minutos.', '请只填写小时和分钟。']],
  ['Keep the original nine headers on row 7 of the Stores sheet.', ['Conserva los nueve encabezados originales de la fila 7 en la hoja «Stores».', '请保留“Stores”工作表第 7 行的九个原始列名。']],
  ['Keep the Brand ID from your original file. Ask your contact for a prefilled template.', ['Conserva el «Brand ID» original. Pide a tu contacto una plantilla con los datos de la marca.', '请保留原始“Brand ID”。请向联系人索取已填写品牌信息的模板。']],
  ['Use only the original columns B through J.', ['Usa únicamente las columnas originales de la B a la J.', '请仅使用原模板的 B 至 J 列。']],
  ['Choose Special hours to apply the times or clear all four time cells.', ['Elige «Special hours» para aplicar los horarios o borra las cuatro celdas de horario.', '请选择“Special hours”以应用营业时段，或清空四个时间单元格。']],
  ['Use the original 19-digit Shop ID. This file only accepts individual stores.', ['Usa el «Shop ID» original de 19 dígitos. Este archivo solo admite tiendas individuales.', '请使用原始的 19 位“Shop ID”。此文件只接受单个门店。']],
  ['Clear all four times for Closed or Open 24 hours.', ['Para «Closed» u «Open 24 hours», deja en blanco las cuatro celdas de horario.', '选择“Closed”或“Open 24 hours”时，请清空四个时间单元格。']],
  ['Enter both opening and closing times for each shift.', ['Ingresa la hora de apertura y cierre de cada turno.', '请为每个时段填写开始和结束时间。']],
  ['Use HH:MM. Shifts must not overlap. Split overnight hours across two dates.', ['Usa HH:MM. Evita turnos superpuestos y divide los que cruzan la medianoche en dos fechas.', '请使用 HH:MM 格式。时段不能重叠，跨午夜的时段需分两天填写。']],
  ['Select Special hours, Closed, Open 24 hours or No change.', ['Elige «Special hours», «Closed», «Open 24 hours» o «No change».', '请选择“Special hours”、“Closed”、“Open 24 hours”或“No change”。']],
  ['No changes selected. Choose a change for at least one store.', ['Selecciona un cambio para al menos una tienda.', '请至少为一家门店选择一项变更。']],
  ['Upload an .xlsx file up to 5 MB.', ['Selecciona un archivo .xlsx de hasta 5 MB.', '请选择不超过 5 MB 的 .xlsx 文件。']],
  ['Choose an .xlsx file up to 5 MB.', ['Selecciona un archivo .xlsx de hasta 5 MB.', '请选择不超过 5 MB 的 .xlsx 文件。']],
  ['File too large', ['Selecciona un archivo .xlsx de hasta 5 MB.', '请选择不超过 5 MB 的 .xlsx 文件。']],
  ['Payload Too Large', ['Selecciona un archivo .xlsx de hasta 5 MB.', '请选择不超过 5 MB 的 .xlsx 文件。']],
  ['Cannot read this workbook. Use the .xlsx template without macros or split large files.', ['No se pudo leer el archivo. Usa la plantilla .xlsx sin macros. Si el archivo es grande, divídelo en varios.', '无法读取工作簿。请使用不含宏的 .xlsx 模板，文件较大时请拆分上传。']],
  ['Use one merchant workbook at a time. Do not combine Stores with the internal Hours sheet.', ['Sube un archivo de comercio a la vez. Mantén las hojas «Stores» y «Hours» en archivos separados.', '请每次上传一个商家工作簿。“Stores”和“Hours”应放在不同文件中。']],
  ['Download the current template and keep the original headers on row 7 of the Hours sheet.', ['Descarga la plantilla actual y conserva los encabezados originales de la fila 7 en «Hours».', '请下载最新模板，保留“Hours”工作表第 7 行的原始列名。']],
  ['Use the Hours sheet for all brands. Only Examples and Completed example are allowed as reference sheets.', ['Usa «Hours» para todas las marcas. Solo se admiten «Examples» y «Completed example» como hojas de referencia.', '请在“Hours”中填写所有品牌的数据。仅可附带“Examples”和“Completed example”两张参考表。']],
  ['Use columns B through H. Add another row for a different period.', ['Usa las columnas B a H. Para otro periodo, agrega una fila.', '请使用 B 至 H 列。其他日期范围请另起一行。']],
  ['Use 08:00-18:00 or CLOSED. Separate shifts with commas. Shifts cannot overlap or cross midnight.', ['Usa 08:00-18:00 o «CLOSED». Separa los turnos con comas y evita que se superpongan o crucen la medianoche.', '请填写如 08:00-18:00 的时段或“CLOSED”。用英文逗号分隔时段，时段不能重叠或跨越午夜。']],
  ['Enter hours or CLOSED for at least one row.', ['Ingresa un horario o «CLOSED» en al menos una fila.', '请至少在一行中填写营业时间或“CLOSED”。']],
  ['Shop ID is unavailable. Check the full ID, store status and brand integration.', ['«Shop ID» no disponible. Revisa el identificador completo, el estado de la tienda y la integración de la marca.', '“Shop ID”不可用。请核对完整编号、门店状态和品牌的集成状态。']],
  ['This brand name matches multiple brands. Enter the Brand ID.', ['Varias marcas tienen este nombre. Ingresa el «Brand ID».', '有多个品牌使用此名称，请填写“Brand ID”。']],
  ['Brand unavailable. Check the brand name or ID and its linked application.', ['Marca no disponible. Revisa el nombre o ID de la marca y la aplicación vinculada.', '品牌不可用。请核对品牌名称或编号，并检查关联的应用。']],
  ['Brand ID does not match this store.', ['El «Brand ID» no corresponde a esta tienda.', '“Brand ID”与该门店不匹配。']],
  ['Brand Name does not match the supplied ID.', ['El «Brand Name» no corresponde al identificador indicado.', '“Brand Name”与所填编号不匹配。']],
  ['Invalid date range.', ['El rango de fechas no es válido.', '日期范围无效。']],
  ['This store does not belong to the brand.', ['Esta tienda no pertenece a la marca indicada.', '该门店不属于指定品牌。']],
  ['Store Name does not match the Shop ID.', ['«Store Name» no corresponde al «Shop ID».', '“Store Name”与“Shop ID”不匹配。']],
  ['No integrated or online stores belong to this brand.', ['Esta marca no tiene tiendas integradas o en línea.', '此品牌没有已接入或在线的门店。']],
  ['Split the file into batches of up to 20,000 stores and 100,000 resulting store periods.', ['Divide el archivo en lotes de hasta 20,000 tiendas y 100,000 periodos en total por lote.', '请分批上传，每批最多 20,000 家门店，合计最多 100,000 个门店时段。']],
  ['Use one permanent hours template. Keep the Weekly hours or Weekly stores sheet. Upload specific dates in Special hours.', ['Usa una plantilla semanal con la hoja «Weekly hours» o «Weekly stores». Sube las fechas específicas en «Special hours».', '请使用包含“Weekly hours”或“Weekly stores”工作表的常规营业时间模板。具体日期请在“Special hours”中上传。']],
  ['Use up to 20,000 weekly rows.', ['El horario semanal admite hasta 20,000 filas.', '每周营业时间最多可填写 20,000 行。']],
  ['Keep the original headers in row 7, including Monday through Sunday.', ['Conserva los encabezados originales de la fila 7, de «Monday» a «Sunday».', '请保留第 7 行的原始列名，包括“Monday”至“Sunday”。']],
  ['Keep the Brand ID from your merchant file.', ['Conserva el «Brand ID» del archivo del comercio.', '请保留商家文件中的“Brand ID”。']],
  ['Keep the original weekly columns.', ['Conserva las columnas originales del horario semanal.', '请保留每周营业时间的原始列。']],
  ['Use Closed, Open 24 hours or 08:00-13:00,15:00-20:00. Shifts cannot overlap or cross midnight.', ['Usa «Closed», «Open 24 hours» o 08:00-13:00,15:00-20:00. Los turnos no pueden superponerse ni cruzar la medianoche.', '请填写“Closed”、“Open 24 hours”或 08:00-13:00,15:00-20:00。时段不能重叠或跨越午夜。']],
  ['Use the original 19-digit Shop ID for this store.', ['Usa el «Shop ID» original de 19 dígitos de esta tienda.', '请使用该门店原始的 19 位“Shop ID”。']],
  ['Enter a weekly schedule for at least one store or brand.', ['Ingresa el horario semanal de al menos una tienda o marca.', '请为至少一家门店或一个品牌填写每周营业时间。']],
  ['At least one day must be open. A week cannot be entirely closed.', ['La tienda debe abrir al menos un día a la semana.', '门店每周至少需要营业一天。']],
  ['Split the workbook into batches of up to 20,000 stores.', ['Divide el archivo en lotes de hasta 20,000 tiendas.', '请分批上传，每批最多 20,000 家门店。']],
  ['This file is unavailable or has expired.', ['El archivo ya no está disponible o venció el plazo de descarga.', '文件不可用或已过期。']],
  ['Could not save the review copy. Upload the workbook again.', ['No se pudo guardar la copia para revisión. Vuelve a subir el archivo.', '无法保存供复核的文件副本。请重新上传。']],
  ['The preview expired or the store data changed. Upload the file again.', ['La vista previa venció o cambiaron los datos de las tiendas. Vuelve a subir el archivo.', '预览已过期或门店数据已变更。请重新上传文件。']],
  ['This task does not support the business hours template.', ['Esta tarea no admite la plantilla de horarios.', '此任务不支持营业时间模板。']],
  ['Example unavailable for this brand.', ['No hay un ejemplo disponible para esta marca.', '此品牌暂无可用示例。']],
  ['Upload an Excel workbook with the .xlsx extension.', ['Sube un archivo de Excel con extensión .xlsx.', '请上传扩展名为 .xlsx 的 Excel 文件。']],
  ['Preview only. No changes were sent to DiDi.', ['Solo vista previa. No se enviaron cambios a DiDi.', '仅供预览，未向滴滴发送任何变更。']],
  ['You already confirmed this upload. Check the existing tasks.', ['Ya confirmaste esta carga. Revisa las tareas existentes.', '你已确认此次上传，请查看已有任务。']],
  ['Another schedule is running for one of these stores. Wait for it to finish.', ['Ya se está actualizando el horario de una de estas tiendas. Espera a que termine.', '其中一家门店正在更新营业时间，请等待更新完成。']],
  ['This upload is already running. Check your tasks.', ['Esta carga está en curso. Revisa tus tareas.', '此次上传正在处理中，请查看你的任务。']],
  ['Select a business hours task.', ['Selecciona una tarea de actualización de horarios.', '请选择营业时间更新任务。']],
  ['Could not process the file.', ['No se pudo procesar el archivo.', '无法处理文件。']],
  ['Could not download the template.', ['No se pudo descargar la plantilla.', '无法下载模板。']],
  ['Could not load the recent files. Try refreshing.', ['No se pudieron cargar los archivos recientes. Actualiza la página.', '无法加载最近的文件，请刷新页面。']],
  ['Could not load the examples. Close and reopen this section to try again.', ['No se pudieron cargar los ejemplos. Cierra esta sección y vuelve a abrirla.', '无法加载示例。请关闭此区域后重新打开。']],
  ['Network Error', ['Error de red. Revisa tu conexión.', '网络错误，请检查网络连接。']],
  ['Failed to fetch', ['No se pudo conectar con el servidor.', '无法连接服务器。']],
  ['Task type is not available', ['Este tipo de tarea no está disponible.', '此任务类型不可用。']],
  ['You do not have access to this task type', ['No tienes permiso para usar este tipo de tarea.', '你无权使用此任务类型。']],
  ['Unauthorized', ['Inicia sesión para continuar.', '请登录后继续。']],
  ['Forbidden', ['No tienes permiso para realizar esta acción.', '你无权执行此操作。']],
  ['Internal server error', ['Error interno del servidor.', '服务器内部错误。']],
]);

const days = new Map<string, [string, string]>([
  ['Monday', ['lunes', '周一']], ['Tuesday', ['martes', '周二']],
  ['Wednesday', ['miércoles', '周三']], ['Thursday', ['jueves', '周四']],
  ['Friday', ['viernes', '周五']], ['Saturday', ['sábado', '周六']],
  ['Sunday', ['domingo', '周日']],
]);

export function hoursMessage(message: string, lang: Lang): string {
  if (lang === 'en' || !message || typeof message !== 'string') return message;
  const index = lang === 'es' ? 0 : 1;
  const tr = (es: string, zh: string) => lang === 'es' ? es : zh;
  const exact = translations.get(message);
  if (exact) return exact[index];

  let match = /^Enter hours or Closed for (\w+)\. Each store needs a full week\.$/.exec(message);
  if (match && days.has(match[1])) {
    const day = days.get(match[1])![index];
    return tr(`Ingresa un horario o «Closed» para el ${day} (${match[1]}). Completa los siete días de la semana.`,
      `请为${day}（${match[1]}）填写营业时间或“Closed”。每家门店都需要完整的一周安排。`);
  }
  match = /^(\w+) already has hours in row (\d+)\. Put both shifts on one row or adjust the days\.$/.exec(message);
  if (match && days.has(match[1])) {
    const day = days.get(match[1])![index];
    return tr(`El ${day} (${match[1]}) ya tiene horario en la fila ${match[2]}. Pon ambos turnos en una sola fila o ajusta los días.`,
      `第 ${match[2]} 行已填写${day}（${match[1]}）的营业时间。请将两个时段填在同一行或调整星期范围。`);
  }
  match = /^Duplicate weekly schedule\. Combine changes with row (\d+)\.$/.exec(message);
  if (match) return tr(`Horario semanal duplicado. Combina los cambios con la fila ${match[1]}.`,
    `每周营业时间重复。请将变更合并到第 ${match[1]} 行。`);
  match = /^Dates overlap with row (\d+) for the same target\. Adjust the dates or combine the rows\.$/.exec(message);
  if (match) return tr(`Las fechas se superponen con las de la fila ${match[1]} para la misma tienda o marca. Ajusta las fechas o combina las filas.`,
    `同一门店或品牌的日期与第 ${match[1]} 行重叠。请调整日期或合并行。`);
  match = /^The integration for Shop ID (\d+) is missing or ambiguous\.(?: Check the store catalog\.)?$/.exec(message);
  if (match) return tr(`Falta la integración de la tienda con Shop ID ${match[1]} o hay varias coincidencias. Revisa el catálogo de tiendas.`,
    `Shop ID ${match[1]} 缺少接入信息或有多个匹配项。请检查门店目录。`);
  match = /^Could not download the example for (.+)\. Try again or check your access to this brand\.$/.exec(message);
  if (match) return tr(`No se pudo descargar el ejemplo de ${match[1]}. Inténtalo de nuevo o revisa tus permisos para esta marca.`,
    `无法下载 ${match[1]} 的示例。请重试或检查你对此品牌的访问权限。`);
  if (/^timeout of \d+ms exceeded$/i.test(message)) return tr('Se agotó el tiempo de espera. Revisa el estado de la tarea antes de volver a enviarla.', '请求超时。重新提交前请检查任务状态。');
  match = /^Request failed with status code (\d{3})$/.exec(message);
  if (match) return tr(`La solicitud falló (HTTP ${match[1]}).`, `请求失败（HTTP ${match[1]}）。`);
  return message;
}
