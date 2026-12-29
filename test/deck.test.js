import test from 'node:test';
import assert from 'node:assert/strict';
import {faceArt} from '../public/deck.js';

test('Full deck has two readable indices and the correct number of pips',()=>{
 for(const suit of ['clubs','diamonds','hearts','spades']){
  for(const rank of ['A','2','3','4','5','6','7','8','9','10','J','Q','K']){
   const html=faceArt(rank,suit);
   assert.equal(html.split('<b>'+rank+'</b>').length-1,2);
   if(Number(rank))assert.equal(html.split('<i style=').length-1,Number(rank));
   if('JQK'.includes(rank))assert.ok(html.includes('class="crown"'));
   const compact=faceArt(rank,suit,true);
   assert.ok(!compact.includes('corner flip'));
   assert.ok(!compact.includes('class="pip spots"'));
  }
 }
 assert.ok(faceArt('JK','JK',true).includes('class="crown"'));
});
test('Only supported ranks and suits produce markup',()=>{
 assert.equal(faceArt('invalid','clubs'),'');
 assert.equal(faceArt('K','invalid'),'');
});
