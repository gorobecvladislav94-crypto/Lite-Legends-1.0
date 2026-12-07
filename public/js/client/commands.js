// Слой команд: единственный путь, которым ввод игрока попадает в игру.
// Команда — простой JSON-объект; она уходит на сервер (или в локальную симуляцию), а проверяет и выполняет её
// shared/sim.js. Клиент сам состояние игры не меняет.
//
//   { type: 'move', x, z }                       идти в точку
//   { type: 'attack' }                           атаковать мишень
//   { type: 'cast', key, aim: {x,z}, target }    применить способность (target: 'dummy' | null)
//   { type: 'castOrder', key }                   направленная способность по выбранной цели
//   { type: 'stop' }
//   { type: 'learn', key }  { type: 'learnAttr' }
//   { type: 'buy', index }  { type: 'sell', slot }
//   { type: 'debug', action }                    только тестовая арена (сервер: ALLOW_DEBUG=0 отключает)
export function createCommands(G) {
  return cmd => { if (cmd && typeof cmd.type === 'string') G.net.send(cmd); };
}
