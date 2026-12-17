/* Configuração – CHAMADA DOS TERCEIROS (Obra 1312). App SEPARADO dos apps de Parte Diária.
   google_client_id: o "ID do cliente" do projeto blbw no Google Cloud (cliente PD EXTERNOS, o mesmo do app BLBW). Não é senha nem chave secreta.
     Em branco = MODO TESTE (entra tocando no nome; não use em obra).
   nuvem_url: endereço /exec do Google Apps Script NOVO da chamada (pasta CHAMADA_NUVEM).
     NUNCA cole aqui o endereço da nuvem do consórcio nem o da BLBW.
   contato_admin: aparece para quem pede acesso. */
'use strict';
const CONFIG_LOGIN = Object.freeze({
  google_client_id: '634120190264-adpdvavl7qstcu4oen29q8at8f09enhg.apps.googleusercontent.com',
  dominio: '',
  contato_admin: 'Wellington Soares Santos Filho – Planejamento e Custos',
  nuvem_url: 'https://script.google.com/macros/s/AKfycbzkTE15vfTggBau7OuQyC8gmeIDv5T-Z2I1F1z702jWUoPCWPikR2rdXdsRCC0cqTqK/exec',   // CHAMADA: /exec do Apps Script da chamada (NUNCA o do consórcio nem o da BLBW)
});
