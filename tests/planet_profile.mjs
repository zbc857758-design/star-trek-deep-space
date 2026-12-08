import {test} from 'node:test';
import assert from 'node:assert/strict';
import {galaxySystem} from '../src/shared/galaxy/generation.js';
import {generatePlanetProfile,planetSurveyEvidence,FIELDS} from '../src/shared/galaxy/planetProfile.js';
import {createPlanetSurvey,validPlanetSurvey} from '../src/shared/galaxy/planetSurvey.js';
import {firstGalaxyLane} from '../src/shared/galaxy/firstLane.js';

test('real catalog constrains exotic habitats, favors M worlds and permits uneven technology',()=>{
  const count={M:0,non:0},civ={M:0,non:0};
  let unusual=false,signals=0,gap=0,total=0;
  for(let seed=1;seed<=3000;seed++){
    const universe={namespace:'072479d9-fe4f-4102-969a-cc27a1f283a3',seed},system=galaxySystem(universe,[2,0,0]);
    for(const p of system.planets){
      const input={planet:p,star:system.star,seed}, profile=generatePlanetProfile(input);
      assert.deepEqual(generatePlanetProfile(input),profile);
      const {environment:e,civilization:c}=profile;
      const cls=e.classId==='M'?'M':'non';
      count[cls]++;total++;
      assert.ok(validPlanetSurvey(p,createPlanetSurvey({...p,gravity_surface:4},1,profile)),JSON.stringify(profile));
      if(!c)continue;
      civ[cls]++;
      assert.deepEqual(Object.keys(c.tech),FIELDS);
      if(c.habitat==='subsurface-ocean'){assert.equal(e.water,'subsurface');unusual=true;}
      if(c.signal){assert.ok(c.tech.propulsion>=3&&c.tech.comms>=2);signals++;}
      if(c.tech.mathematics===0&&c.tech.energy>=4)gap++;
      assert.notEqual(planetSurveyEvidence(profile),'no-confirmed-signals');
    }
  }
  assert.ok(total>=10000);
  assert.ok(civ.M/count.M>3*civ.non/count.non);
  assert.ok(unusual&&signals>0&&gap>0);
  console.log({total,count,civ,signals,gap});
});
test('ordinary chart/flight does not expose civilization truth or research flags',()=>{
  const lane=firstGalaxyLane({namespace:'072479d9-fe4f-4102-969a-cc27a1f283a3',seed:1,generation:1});
  for(const p of lane.planets) assert.ok(!('environment' in p)&&!('civilization' in p));
});
