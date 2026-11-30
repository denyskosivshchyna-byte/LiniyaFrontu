import { useEffect, useRef } from 'react';
import { mountGame } from './game/engine';

export default function App() {
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const el = rootRef.current;
    if (!el) return;
    return mountGame(el);
  }, []);

  return (
    <div id="game" ref={rootRef}>
      <canvas id="view" />

      <div id="hud" hidden>
        <div id="dim" />
        <div id="hurt" />
        <div id="scope" hidden />
        <canvas id="mini" width={560} height={560} hidden />
        <div id="top">
          <div id="score" />
          <div id="flags" />
          <div id="compass" />
        </div>
        <div id="feed" />
        <div id="msg" />
        <div id="warn" />
        <div id="droneUI" hidden>
          <div id="droneInfo" />
          <div id="droneHelp" />
        </div>
        <button id="act" hidden type="button">
          <span id="actT" />
          <i id="actBar" />
        </button>
        <div id="vitals">
          Здоров'я <span id="hpT" />
          <div className="bar">
            <i id="hpB" style={{ background: 'var(--ok)' }} />
          </div>
          Витривалість
          <div className="bar">
            <i id="stB" style={{ background: 'var(--accent)' }} />
          </div>
          <span id="items" />
          <br />
          <span id="stance" />
        </div>
        <div id="ammo">
          <div id="wname" />
          <b id="mag" /> <span id="res" />
        </div>
        <div id="touch" hidden>
          <button id="pauseBtn" type="button">
            Пауза
          </button>
          <div id="stick">
            <div id="knob" />
          </div>
          <div id="tbtns">
            <button data-k="heal" type="button">
              Бинт
            </button>
            <button data-k="nade" type="button">
              Граната
            </button>
            <button data-k="reload" type="button">
              Заряд.
            </button>
            <button data-k="up" type="button">
              Вгору
            </button>
            <button data-k="map" type="button">
              Карта
            </button>
            <button data-k="prone" type="button">
              Лягти
            </button>
            <button data-k="crouch" type="button">
              Присісти
            </button>
            <button data-k="aim" type="button">
              Приціл
            </button>
            <button data-k="fire" type="button">
              ВОГОНЬ
            </button>
          </div>
        </div>
      </div>

      <div id="menu" className="screen">
        <div className="panel">
          <div>
            <h1>
              Лінія фронту<span className="tag">БЕТА 1.3</span>
            </h1>
          </div>
          <p>
            Мілсім-орієнтований тактичний шутер з незалежним оглядом у кабіні, реалістичною підвіскою та фізикою колісної техніки.
          </p>
          <fieldset>
            <legend>Напрямок</legend>
            <div className="opts" data-g="dir">
              <button data-v="bakhmut" aria-pressed="true" type="button">
                Бахмутський<small>Зруйноване місто, вирви</small>
              </button>
              <button data-v="vovchansk" aria-pressed="false" type="button">
                Вовчанський<small>Густий ліс і річка</small>
              </button>
              <button data-v="sloviansk" aria-pressed="false" type="button">
                Слов'янський<small>Степ і крейдяні пагорби</small>
              </button>
              <button data-v="pokrovsk" aria-pressed="false" type="button">
                Покровський<small>Шахтарське селище, терикон</small>
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Сторона</legend>
            <div className="opts" data-g="side">
              <button id="sideUA" data-v="ua" aria-pressed="true" type="button">
                <b>ЗСУ</b>
                <small>Синьо-жовті мітки</small>
              </button>
              <button id="sideRU" data-v="ru" aria-pressed="false" type="button">
                <b>ЗС РФ</b>
                <small>Червоні мітки</small>
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Режим</legend>
            <div className="opts" data-g="mode">
              <button data-v="conflict" aria-pressed="true" type="button">
                Конфлікт<small>Захоплюйте точки А, Б, В</small>
              </button>
              <button data-v="defense" aria-pressed="false" type="button">
                Оборона<small>Відбийте 5 хвиль на точці Б</small>
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Спеціальність</legend>
            <div className="opts" data-g="cls">
              <button data-v="rifle" aria-pressed="true" type="button">
                Стрілець<small>M4 / штатний</small>
              </button>
              <button data-v="ak" aria-pressed="false" type="button">
                АК-47<small>7.62</small>
              </button>
              <button data-v="smg" aria-pressed="false" type="button">
                ПП-2000<small>Пістолет-кулемет</small>
              </button>
              <button data-v="shotgun" aria-pressed="false" type="button">
                Сайга<small>Дробовик</small>
              </button>
              <button data-v="mg" aria-pressed="false" type="button">
                ПКМ<small>Кулемет</small>
              </button>
              <button data-v="sniper" aria-pressed="false" type="button">
                СВД<small>Снайперка</small>
              </button>
              <button data-v="barrett" aria-pressed="false" type="button">
                Barrett<small>.50 BMG</small>
              </button>
              <button data-v="rpg" aria-pressed="false" type="button">
                РПГ-7<small>Гранатомет</small>
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Складність</legend>
            <div className="opts" data-g="diff">
              <button data-v="0" aria-pressed="false" type="button">
                Новобранець
              </button>
              <button data-v="1" aria-pressed="true" type="button">
                Боєць
              </button>
              <button data-v="2" aria-pressed="false" type="button">
                Ветеран
              </button>
            </div>
          </fieldset>
          <fieldset>
            <legend>Час доби</legend>
            <div className="opts" data-g="time">
              <button data-v="day" aria-pressed="true" type="button">
                День
              </button>
              <button data-v="dusk" aria-pressed="false" type="button">
                Вечір
              </button>
              <button data-v="fog" aria-pressed="false" type="button">
                Туман
              </button>
            </div>
          </fieldset>
          <button className="go" id="start" type="button">
            У бій
          </button>
          <div className="keys">
            WASD · Shift біг/газ · Space стрибок/ручник · C/Z стійка · E сісти/вийти в авто · C у техніці — камера · Миша в кабіні — огляд голови · R заряд/центрувати огляд · G граната · H бинт · <b>N міна</b>
            <br />
            На базі підійдіть до <b>арсеналу</b> (зброя 1–8), <b>казарми</b> (переодяг), складу набоїв або медпункту
          </div>
        </div>
      </div>

      <div id="pause" className="screen" hidden>
        <div className="panel" style={{ maxWidth: 360 }}>
          <h2>Пауза</h2>
          <button className="go" id="resume" type="button">
            Продовжити
          </button>
          <button id="quit" type="button">
            Вийти в меню
          </button>
        </div>
      </div>

      <div id="dead" className="screen" hidden>
        <div className="panel" style={{ maxWidth: 420 }}>
          <h2>Вас поранено</h2>
          <p id="deadT" />
          <div className="opts" id="spawns" />
        </div>
      </div>

      <div id="end" className="screen" hidden>
        <div className="panel" style={{ maxWidth: 420 }}>
          <h2 id="endT" />
          <p id="endS" />
          <button className="go" id="again" type="button">
            У меню
          </button>
        </div>
      </div>
    </div>
  );
}
