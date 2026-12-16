import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {executionTime, wallClock} from '../src/pages/tasks/hours-time.ts';

const from=(zone,date,time)=>executionTime({later:true,zone,date,time});

test('pilot execution follows the selected zone, independently of the browser zone',()=>{
  assert.equal(from('America/Mexico_City','2027-01-04','22:30'),'2027-01-05T04:30:00.000Z');
  assert.equal(from('America/Bogota','2027-01-04','22:30'),'2027-01-05T03:30:00.000Z');
  assert.equal(from('Asia/Shanghai','2027-01-05','00:00'),'2027-01-04T16:00:00.000Z');
  assert.deepEqual(wallClock(Date.parse('2027-01-04T16:00:00Z'),'Asia/Shanghai'),{date:'2027-01-05',time:'00:00'});
});

test('a missing hour, repeated hour, impossible date or incomplete time cannot be submitted',()=>{
  assert.equal(from('America/New_York','2027-03-14','02:30'),null);
  assert.equal(from('America/New_York','2027-11-07','01:30'),null);
  assert.equal(from('America/New_York','2027-03-14','03:30'),'2027-03-14T07:30:00.000Z');
  assert.equal(from('UTC','2027-02-29','08:00'),null);
  assert.equal(from('UTC','2027-12-24',''),null);
});
