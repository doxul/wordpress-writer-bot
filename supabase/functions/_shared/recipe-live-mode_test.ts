import { assertEquals } from 'https://deno.land/std@0.224.0/assert/mod.ts';
import { isLiveRecipeJob, liveRecipeCardModel, firstLiveTopicIndex, paidWindowReady, shouldStartPaidCarry, livePublicationIndex } from './recipe-live-mode.ts';
Deno.test('only the two approved DeepInfra recipe jobs transition live', () => {
  for (const id of ['9536d0ea-3bc0-4e40-af3b-c81921b5edb9','ddfa6897-42f6-49cb-b222-a1e3bd8ec08a','800a8525-190a-4414-83b0-99963caae12d','da4ab236-594d-4a45-8410-33165b943ce2']) {
    assertEquals(isLiveRecipeJob(id,'deepinfra','recipe'),true);
    assertEquals(liveRecipeCardModel(id,'deepinfra','recipe'),'mistralai/Mistral-Small-24B-Instruct-2501');
    assertEquals(isLiveRecipeJob(id,'mistral','recipe'),false);
    assertEquals(isLiveRecipeJob(id,'deepinfra','listicle_2027'),false);
  }
  assertEquals(isLiveRecipeJob('another-job','deepinfra','recipe'),false);
  assertEquals(liveRecipeCardModel('another-job','deepinfra','recipe'),undefined);
});
Deno.test('paid topics are reserved, not regenerated or counted as completed', () => {
  const topics = ['paid','done','unpaid','later-paid'].map(name => ({name}));
  const completed = [{topic:'done'}], reserved = new Set(['paid','later-paid']);
  assertEquals(firstLiveTopicIndex(topics,completed,[],reserved),2);
  assertEquals(firstLiveTopicIndex(topics,[...completed,{topic:'unpaid'}],[],reserved),4);
  assertEquals(firstLiveTopicIndex(topics,completed,[],new Set()),0);
});
Deno.test('paid output drains only when main and repair providers are terminal', () => {
  assertEquals(paidWindowReady([{status:'completed'}],[{status:'finalizing'}]),false);
  assertEquals(paidWindowReady([{status:'completed'},{status:'in_progress'}],[]),false);
  assertEquals(paidWindowReady([{status:'completed'}],[{status:'completed'}]),true);
  assertEquals(paidWindowReady([],[]),false);
});

Deno.test('paid transient failures get a batch-only catch-up after open windows drain', () => {
  assertEquals(shouldStartPaidCarry(0,3),true);
  assertEquals(shouldStartPaidCarry(1,3),false);
  assertEquals(shouldStartPaidCarry(0,0),false);
});

Deno.test('live publication keeps absolute indexes across reserved and handled gaps', () => {
  const topics = ['unpaid-a','paid-b','done','unpaid-c'].map(name => ({name}));
  assertEquals(livePublicationIndex(topics,'unpaid-c',1),3);
  assertEquals(livePublicationIndex(topics,'unpaid-a',0),0);
});
